// Only keep CRM history fields. Never persist raw payloads, notes or audio URLs.
function number(value) {
  const input = String(value ?? '').replace(/[\s().-]/g, '');
  if (!/^\+?\d{5,17}$/.test(input)) return '';
  const digits = input.replace(/^(?:\+|00)/, '').replace(/^330(?=\d{9}$)/, '33');
  return /^0[1-9]\d{8}$/.test(input) ? '33' + digits.slice(1) : digits;
}

function utc(value) {
  const stamp = String(value ?? '').trim().replace(/ UTC$/, 'Z').replace(' ', 'T');
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?$/i.test(stamp))
    throw new Error('Invalid timestamp');
  const parsed = new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(stamp) ? stamp : stamp + 'Z');
  return parsed.toISOString();
}

// A receipt requires one standalone, canonical portal URL. Redaction below
// is deliberately broader, including malformed links and quoted replies.
export function documentRecipient(raw) {
  const digits = number(raw.externalNumber ?? raw.externalPhoneNumber);
  if (/^33[67]\d{8}$/.test(digits)) return '0' + digits.slice(2);
  return /^(?!33)[1-9]\d{6,14}$/.test(digits) ? '+' + digits : null;
}

export function sentDocumentToken(raw) {
  if (raw?.eventName !== 'SMS' || raw.smsDirection !== 'SENT' || typeof raw.body !== 'string')
    return null;
  const link = /(?:^|\s)https:\/\/crm\.relaisparebrise\.fr\/d\/([a-f0-9]{64}|[A-Za-z0-9_-]{24})(?=[.,!]?(?:\s|$))/;
  const match = link.exec(raw.body);
  if (!match) return null;
  const rest = raw.body.slice(0, match.index) + ' ' + raw.body.slice(match.index + match[0].length);
  if (/\/\/|(?:https?|tel|sms|mailto):|www\.|[\p{L}\d-]\.[\p{L}]{2,}/iu.test(rest)) return null;
  return match[1];
}

export function toEvent(raw, line, source = 'webhook') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid event');
  const webhook = source === 'webhook';
  const event = webhook ? raw.eventName : source === 'messages' ? 'SMS' : 'CDR';
  if (!['CDR', 'VM', 'RECORDING', 'SMS'].includes(event) || raw.test === true || raw.isTest === true)
    return null;
  if (number(webhook ? raw.onoffUserNumber : raw.numberIdRef) !== line) return null;
  const id = String(raw.id ?? '').trim();
  if (webhook && id === '12345' && raw.onoffUserEmail === 'john.doe@example.com') return null;
  if (!id || id.length > 255 || /[\u0000-\u001f]/.test(id) || !['string','number'].includes(typeof raw.id))
    throw new Error('Invalid event id');
  const sms = event === 'SMS';
  const vm = event === 'VM';
  const external = number(raw.externalNumber ?? raw.externalPhoneNumber);
  const phone = /^33[1-9]\d{8}$/.test(external) ? '0' + external.slice(2) : null;
  const display = phone ?? (external ? '+' + external : 'Numéro masqué');
  const base = {
    line, phone, external_id: (sms ? 'sms:' : vm ? 'voicemail:' : 'call:') + id,
    created_at: utc(sms ? raw.date : webhook ? raw.callStarted : raw.startedDate),
  };
  if (sms) {
    const sent = webhook ? { SENT: true, RECEIVED: false }[raw.smsDirection] : raw.smsSent;
    if (typeof sent !== 'boolean' || typeof raw.body !== 'string') throw new Error('Invalid SMS');
    const body = raw.body.replace(/\0/g, '');
    const document = /crm\.relaisparebrise\.fr\/d\//i.test(body);
    // Logs can be read by advisors. Keep authentication codes out of CRM history.
    const sensitive = !sent && /(?:\b(?:otp|2fa|one.time|verification code|security code|login code)\b|code (?:de |d['’])?(?:confirmation|sécurité|connexion|vérification|authentification|validation)|\bcode\b.{0,12}\d{4,8}\b)/i.test(body);
    return {
      ...base, type: sent ? 'sms_outbound' : 'sms_inbound', direction: sent ? 'outbound' : 'inbound',
      status: sent ? 'sent' : 'received', duration_seconds: null,
      content: document ? '[Lien de dépôt de documents masqué]' : sensitive ? '[Code confidentiel masqué]' : body,
      subject: 'Onoff · SMS · ' + display,
    };
  }
  const direction = String((webhook ? raw.callDirection : raw.direction) ?? (vm ? 'INBOUND' : '')).toLowerCase();
  if (!['inbound','outbound'].includes(direction)) throw new Error('Invalid direction');
  const seconds = vm ? raw.voicemailDuration : webhook ? raw.callDuration : raw.duration;
  const duration = Number.isFinite(Number(seconds)) && seconds != null
    ? Math.max(0, Math.min(2147483647, Math.floor(Number(seconds)))) : null;
  const state = String((webhook ? raw.callStatus : raw.status) ?? '').toUpperCase();
  const answered = ['ANSWERED','ANSWER','CONNECTED','COMPLETED'].includes(state);
  const failed = ['WRONG_NUMBER','FAILED','CONGESTION','CHANUNAVAIL'].includes(state);
  const missed = !vm && !answered && !failed && direction === 'inbound';
  const label = vm ? 'Message vocal' : missed ? 'Appel manqué' : direction === 'inbound' ? 'Appel reçu' : 'Appel sortant';
  return {
    ...base, type: vm ? 'voicemail' : missed ? 'call_missed' : 'call_' + direction, direction,
    status: vm ? 'received' : answered ? 'answered' : failed ? 'failed' : missed ? 'missed' : 'cancelled',
    content: null, subject: 'Onoff · ' + label + ' · ' + display, duration_seconds: duration,
  };
}

const gateway = 'https://public-apigateway.onoffapp.net/api/v1/';
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
export function publicApi(key, fetcher = fetch, pause = wait) {
  if (!/^[\x21-\x7e]{8,2048}$/.test(key)) throw new Error('Invalid key');
  let used = false;
  async function get(path, params) {
    if (used) await pause(550);
    used = true;
    const url = new URL(gateway + path);
    if (params) url.search = new URLSearchParams(params).toString();
    const res = await fetcher(url, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { 'X-API-KEY': key, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error('Onoff unavailable');
    return await res.json();
  }
  async function verify(line) {
    if (!/^33[1-9]\d{8}$/.test(line)) throw new Error('Invalid line');
    const item = await get('numbers/' + line);
    if (number(item?.id) !== line || !item.userIdRef || item.active === false || item.disabled === true)
      throw new Error('Line unavailable');
    return String(item.userIdRef);
  }
  async function history(line, now = Date.now(), { callsOnly = false } = {}) {
    const memberIdRef = await verify(line);
    const day = 86400000;
    const isoDay = ms => new Date(ms).toISOString().slice(0,10);
    const common = {
      startDate: isoDay(now - day), endDate: isoDay(now + day),
      memberIdRef, numberIdRef: line, limit: '50',
    };
    const events = [];
    for (const kind of (callsOnly ? ['calls'] : ['calls', 'messages'])) {
      const field = kind === 'messages' ? 'messagesLogs' : 'callLogs';
      const seen = new Set();
      let offset = '';
      do {
        const data = await get(kind, offset ? { ...common, offset } : common);
        if (!Array.isArray(data[field])) throw new Error('Unexpected response');
        for (const row of data[field]) {
          if (row.memberIdRef && String(row.memberIdRef) !== memberIdRef) continue;
          const event = toEvent(row, line, kind);
          if (!event) continue;
          const timestamp = Date.parse(event.created_at);
          if (timestamp >= now - day && timestamp <= now) events.push(event);
        }
        offset = data.nextOffset == null ? '' : String(data.nextOffset);
        if (offset && (seen.has(offset) || seen.size >= 9)) throw new Error('Incomplete history');
        seen.add(offset);
      } while (offset);
    }
    return events;
  }
  return { verify, history };
}
