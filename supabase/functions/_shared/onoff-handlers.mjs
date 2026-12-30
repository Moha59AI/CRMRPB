import { createHash, timingSafeEqual } from 'node:crypto';
import { documentRecipient, publicApi, sentDocumentToken, toEvent } from './onoff.mjs';
import { contactApi } from './onoff-contacts.mjs';

const origin = 'https://crm.relaisparebrise.fr';
const cors = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function readJson(req, limit) {
  if (!req.body || Number(req.headers.get('content-length')) > limit) throw new Error('Bad body');
  const bytes = new Uint8Array(limit);
  let length = 0;
  for await (const part of req.body) {
    bytes.set(part, length);
    length += part.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
}

export function handlers(url, serviceKey, fetcher = fetch) {
  if (!url || !serviceKey) throw new Error('Missing configuration');
  async function db(path, payload) {
    const res = await fetcher(url + '/rest/v1/' + path, {
      method: payload ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (!res.ok) throw new Error('Storage unavailable');
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  const secretName = (type, cfg) => 'onoff_' + type + '_' + cfg.id;
  const secret = (type, cfg) => db('rpc/vault_read_secret', { secret_name: secretName(type, cfg) });
  const ingest = (cfg, events, source) => db('rpc/onoff_ingest', {
    p_installation: cfg.id, p_events: events, p_source: source,
  });

  // Team numbers are calls-only for normal ingestion. A candidate document
  // receipt goes through its own restricted RPC, never through onoff_ingest.
  const teamLines = cfg => (cfg.onoff_call_lines ?? []).filter(a => a.line !== cfg.line);
  function eventForLine(raw, cfg, documentToken) {
    const primary = toEvent(raw, cfg.line);
    if (primary || (raw.eventName === 'SMS' && !documentToken)) return primary;
    for (const assignment of teamLines(cfg)) {
      const event = toEvent(raw, assignment.line);
      if (event && Date.parse(event.created_at) >= Date.parse(assignment.starts_at)) return event;
    }
    return null;
  }

  async function webhook(req) {
    const reply = (code) => Response.json({}, { status: code, headers: { 'Cache-Control': 'no-store' } });
    if (req.method !== 'POST') return reply(405);
    const id = new URL(req.url).searchParams.get('integration');
    const key = req.headers.get('X-API-KEY') ?? '';
    if (!uuid.test(id ?? '') || !/^[0-9a-f]{64}$/.test(key)) return reply(401);
    try {
      const expected = await secret('webhook', { id });
      const enc = new TextEncoder();
      if (!/^[0-9a-f]{64}$/.test(expected ?? '') ||
          !timingSafeEqual(enc.encode(key), enc.encode(expected))) return reply(401);
      const [cfg] = await db('onoff_settings?select=id,line,onoff_call_lines(line,starts_at)&id=eq.' + id);
      if (!cfg) return reply(401);
      let event, token, phone;
      try {
        const raw = await readJson(req, 65536);
        token = sentDocumentToken(raw);
        if (token) phone = documentRecipient(raw);
        event = eventForLine(raw, cfg, token);
      } catch {
        return reply(400);
      }
      // Acknowledge probes and other lines without adding fake history.
      if (!event) return reply(200);
      if (token) {
        if (!phone || event.external_id.includes(token)) return reply(200);
        await db('rpc/onoff_document_receipt', {
          p_installation: cfg.id, p_line: event.line, p_phone: phone,
          p_external_id: event.external_id, p_sent_at: event.created_at,
          p_token_hash: createHash('sha256').update(token, 'utf8').digest('hex'),
        });
      } else {
        await ingest(cfg, [event], 'webhook');
      }
      return reply(200);
    } catch {
      return reply(503); // Onoff can retry. Never log the payload or headers.
    }
  }

  async function admin(req) {
    const reply = (code, data = {}) => Response.json(data, {
      status: code, headers: { ...cors, 'Cache-Control': 'no-store' },
    });
    const from = req.headers.get('origin');
    if (from && from !== origin) return reply(403);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return reply(405);
    const bearer = req.headers.get('authorization') ?? '';
    if (!/^Bearer [^\s]+$/i.test(bearer)) return reply(401);
    try {
      // Verify the live session. Neither the workspace nor the actor comes from the body.
      const user = await fetcher(url + '/auth/v1/user', {
        headers: { apikey: serviceKey, Authorization: bearer },
        redirect: 'error', signal: AbortSignal.timeout(6000),
      });
      if (!user.ok) return reply(401);
      const { id } = await user.json();
      if (!uuid.test(id ?? '')) return reply(403);
      const [cfg] = await db('onoff_settings?select=*,onoff_call_lines(line,starts_at,last_call,last_sync)&owner_id=eq.' + id);
      if (!cfg) return reply(403);
      const [role] = await db('profiles?select=role&id=eq.' + id + '&workspace_id=eq.' + cfg.workspace_id);
      if (role?.role !== 'admin') return reply(403);
      const body = await readJson(req, 4096).catch(() => null);
      if (body?.action === 'status') {
        const [hook, api] = await Promise.all([secret('webhook', cfg), secret('api', cfg)]);
        return reply(200, {
          line: '0' + cfg.line.slice(2),
          callLines: teamLines(cfg).map(a => ({
            number: '0' + a.line.slice(2), lastCall: a.last_call, lastSync: a.last_sync,
          })),
          webhookUrl: url + '/functions/v1/onoff-webhook?integration=' + cfg.id,
          webhookReady: !!hook, apiReady: !!api,
          lastSms: cfg.last_sms, lastCall: cfg.last_call, lastSync: cfg.last_sync,
        });
      }
      if (body?.action === 'reveal') {
        const webhookKey = await secret('webhook', cfg);
        return webhookKey ? reply(200, { webhookKey }) : reply(409);
      }
      if (body?.action === 'save_api' && typeof body.apiKey === 'string') {
        const key = body.apiKey.trim();
        try {
          await publicApi(key, fetcher).verify(teamLines(cfg)[0]?.line ?? cfg.line);
        } catch {
          return reply(422);
        }
        await db('rpc/vault_update_secret', { secret_name: secretName('api', cfg), new_secret: key });
        return reply(200, { apiReady: true });
      }
      if (body?.action === 'contact_preview') {
        const key = await secret('api', cfg);
        if (!key) return reply(409);
        const api=contactApi(key,fetcher);
        if (body.emails !== undefined) return reply(200,{targets:await api.previewTargets(body.emails,cfg.line)});
        return reply(200,await api.preview(cfg.line));
      }
      // A cached single-button client must still work during a number transfer.
      // With a single added team line, its default import is calls only.
      // New clients ask explicitly for either the owner or a precise team line.
      const legacyTeam = body?.action === 'sync' && teamLines(cfg).length === 1;
      if (body?.action === 'sync_calls' || legacyTeam) {
        const assignment = legacyTeam ? teamLines(cfg)[0]
          : teamLines(cfg).find(a => '0' + a.line.slice(2) === body.number);
        if (!assignment) return reply(403);
        const key = await secret('api', cfg);
        if (!key) return reply(409);
        const logs = await publicApi(key, fetcher).history(assignment.line, Date.now(), { callsOnly: true });
        const events = logs.filter(e => Date.parse(e.created_at) >= Date.parse(assignment.starts_at));
        const imported = await ingest(cfg, events, 'api');
        return reply(200, { imported, total: events.length });
      }
      if (body?.action === 'sync' || body?.action === 'sync_primary') {
        const key = await secret('api', cfg);
        if (!key) return reply(409);
        const events = await publicApi(key, fetcher).history(cfg.line);
        const imported = await ingest(cfg, events, 'api');
        return reply(200, { imported });
      }
      return reply(400);
    } catch {
      return reply(503);
    }
  }
  return { admin, webhook };
}
