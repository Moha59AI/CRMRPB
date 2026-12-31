import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { handlers } from '../supabase/functions/_shared/onoff-handlers.mjs';
import { publicApi, toEvent } from '../supabase/functions/_shared/onoff.mjs';

const db = 'https://project.invalid';
const installation = '12340000-0000-4000-8000-000000000022';
const owner = '33639980001';
const staff = '33639980002';
const key = 'b'.repeat(64);
const token = 'A0-_'.repeat(6);
const portal = 'https://crm.relaisparebrise.fr/d/';
const sms = {
  id: 'log-101', eventName: 'SMS', smsDirection: 'SENT', onoffUserNumber: staff,
  date: '2026-12-10T10:05:06+01:00', externalNumber: '+33 6 39 98 00 11',
  body: 'Bonjour, déposez vos documents ici : ' + portal + token + ' — Relais Pare-Brise',
};

function setup(result = true) {
  const writes = [];
  const app = handlers(db, 'fixture', async (url, options) => {
    assert.equal(new URL(url).origin, db);
    const path = new URL(url).pathname;
    if (path === '/rest/v1/rpc/vault_read_secret') {
      assert.deepEqual(JSON.parse(options.body), { secret_name: 'onoff_webhook_' + installation });
      return Response.json(key);
    }
    if (path === '/rest/v1/onoff_settings') return Response.json([{
      id: installation, line: owner, onoff_call_lines: [{ line: staff, starts_at: '2026-12-10T08:00:00Z' }],
    }]);
    writes.push({ path, body: JSON.parse(options.body) });
    return Response.json(result, { status: result == null ? 500 : 200 });
  });
  const webhook = (fields = {}, secret = key) => app.webhook(new Request(
    db + '/functions/v1/onoff-webhook?integration=' + installation,
    { method: 'POST', headers: { 'X-API-KEY': secret }, body: JSON.stringify({ ...sms, ...fields }) },
  ));
  return { writes, webhook };
}

test('a sent document SMS on each registered line passes only its hash and verified metadata', async () => {
  for (const [line, value] of [[owner, 'a2'.repeat(32)], [staff, token]]) {
    const { webhook, writes } = setup();
    const response = await webhook({
      onoffUserNumber: '+' + line, body: sms.body.replace(token, value),
      workspace_id: 'forged', lead_id: 'forged', onoffUserEmail: 'private@example.invalid',
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {});
    assert.deepEqual(writes, [{
      path: '/rest/v1/rpc/onoff_document_receipt',
      body: {
        p_installation: installation, p_line: line, p_external_id: 'sms:log-101',
        p_phone: '0639980011', p_sent_at: '2026-12-10T09:05:06.000Z',
        p_token_hash: createHash('sha256').update(value, 'utf8').digest('hex'),
      },
    }]);
    assert.ok(!JSON.stringify(writes).includes(value));
  }
});

test('staff SMS outside a single canonical sent link never go to storage', async () => {
  const { webhook, writes } = setup();
  assert.equal((await webhook({}, 'f'.repeat(64))).status, 401);
  for (const fields of [
    { eventName: 'OTHER' }, { smsDirection: 'RECEIVED' }, { smsDirection: 'FAILED' },
    { body: 'Un message privé' }, { test: true }, { isTest: true },
    { onoffUserNumber: '33639980003' }, { date: '2026-12-10T07:59:59Z' },
    { externalNumber: 'anonymous' }, { id: token },
    { body: portal + token.slice(1) }, { body: portal + token + 'A' },
    { body: portal + 'z'.repeat(64) }, { body: portal + token + '?x=2' },
    { body: portal + token + '/suite' }, { body: portal + token + '#fragment' },
    { body: portal.replace('https:', 'http:') + token },
    { body: portal.replace('.fr/', '.fr.invalid/') + token },
    { body: 'https://other.invalid/?url=' + portal + token },
    { body: sms.body + ' ' + portal + token }, { body: sms.body + ' https://other.invalid' },
    { body: 'other.invalid ' + sms.body }, { body: sms.body + ' www.example.org' },
  ]) assert.equal((await webhook(fields)).status, 200);
  assert.deepEqual(writes, []);
});

test('replays keep the same provider ID, unmatched claims never fall back, and failures allow retry', async () => {
  const { webhook, writes } = setup(false);
  for (const line of [owner, staff]) {
    const fields = { onoffUserNumber: line };
    assert.equal((await webhook(fields)).status, 200);
    assert.equal((await webhook(fields)).status, 200);
  }
  assert.equal(writes.length, 4);
  assert.deepEqual(writes[0], writes[1]);
  assert.deepEqual(writes[2], writes[3]);
  assert.ok(writes.every(w => w.path === '/rest/v1/rpc/onoff_document_receipt'));
  const unavailable = setup(null);
  assert.equal((await unavailable.webhook()).status, 503);
  assert.equal(unavailable.writes.length, 1);
});

test('ordinary owner traffic takes the usual route, and document text is masked in both directions', async () => {
  const { webhook, writes } = setup();
  for (const smsDirection of ['RECEIVED', 'SENT']) {
    assert.equal((await webhook({ onoffUserNumber: owner, smsDirection, body: 'Bonjour !' })).status, 200);
    const event = toEvent({ ...sms, smsDirection }, staff);
    assert.equal(event.content, '[Lien de dépôt de documents masqué]');
  }
  assert.equal(writes.length, 2);
  assert.ok(writes.every(w => w.path === '/rest/v1/rpc/onoff_ingest'
    && w.body.p_events[0].content === 'Bonjour !'));
  await webhook({ onoffUserNumber: owner, smsDirection: 'RECEIVED' });
  assert.equal(writes[2].body.p_events[0].content, '[Lien de dépôt de documents masqué]');
});

test('a primary history import masks the entire message without changing its idempotency key', async () => {
  const pages = [{ id: owner, userIdRef: 'member' }, { callLogs: [] }, { messagesLogs: [{
    id: sms.id, numberIdRef: owner, externalNumber: sms.externalNumber,
    body: sms.body, date: sms.date, smsSent: true,
  }] }];
  const api = publicApi('fixture-key', async () => Response.json(pages.shift()), async () => {});
  const events = await api.history(owner, Date.parse('2026-12-10T09:10:00Z'));
  assert.equal(events.length, 1);
  assert.equal(events[0].external_id, 'sms:log-101');
  assert.equal(events[0].content, '[Lien de dépôt de documents masqué]');
  assert.doesNotMatch(JSON.stringify(events), /Bonjour|relaisparebrise|A0-_/);
});

test('the SQL receipt is service-only, scoped, idempotent and cannot downgrade complete or archived leads', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261230212000_onoff_document_receipt.sql', import.meta.url), 'utf8');
  assert.match(sql, /security invoker set search_path = ''/);
  assert.match(sql, /revoke all on function public\.onoff_document_receipt\([^)]+\)\s+from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.onoff_document_receipt\([^)]+\)\s+to service_role/);
  assert.doesNotMatch(sql, /p_body|p_content|p_message|p_token\b|p_events|onoff_ingest/);
  assert.match(sql, /a\.installation_id = cfg\.id[\s\S]+a\.line = p_line and a\.starts_at <= p_sent_at/);
  assert.match(sql, /p\.workspace_id = cfg\.workspace_id/);
  assert.match(sql, /cfg\.id = p_installation and \(cfg\.line = p_line or a\.line is not null\)/);
  assert.match(sql, /r\.workspace_id = v_workspace and r\.token_hash = p_token_hash/);
  assert.match(sql, /r\.created_at <= p_sent_at \+ interval '3 seconds' and p_sent_at < r\.expires_at/);
  assert.match(sql, /r\.revoked_at is null/);
  assert.match(sql, /l\.archived_at is null and public\.onoff_contact_phone\(l\.phone\) = public\.onoff_contact_phone\(p_phone\)/);
  assert.match(sql, /on conflict \(workspace_id, provider, external_id\) do update[\s\S]+existing\.user_id is null[\s\S]+if not found then return false; end if;\s+update public\.leads/);
  assert.match(sql, /l\.archived_at is null\s+and l\.status in \('new','to_call','calling','nrp','interested'\)/);
  assert.match(sql, /and not exists \([\s\S]+r\.workspace_id = v_workspace and r\.lead_id = v_lead and r\.status = 'complete'/);
});

test('international recipients retain their country code for the exact document match', async () => {
  const { webhook, writes } = setup();
  await webhook({ externalNumber: '+1 202 555 0115' });
  assert.equal(writes[0].body.p_phone, '+12025550115');
});
