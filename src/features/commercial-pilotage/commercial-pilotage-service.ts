import { supabase } from '@/lib/supabase';

export type PilotagePeriod = 'today' | 'week' | 'month';
export const PILOTAGE_QUERY_KEY = ['commercial-pilotage'] as const;
const PAGE_SIZE = 500;
const CHUNK_SIZE = 80;
const parisDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
});
const parisOffset = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' });
type Row = { id: string; lead_id: string | null; type: string; provider: string; status: string; duration_seconds?: number | null };
type ResultTrace = { entity_id: string | null; description: string | null; created_at: string };
export type PilotageStats = {
  launched: number;
  results: number;
  sms: number;
  inbound: { received: number; answered: number; missed: number } | null;
  outbound?: { placed: number; answered: number };
  talkSeconds?: number | null;
};

function offsetAt(date: Date): number {
  const part = parisOffset.formatToParts(date).find(p => p.type === 'timeZoneName')?.value ?? '';
  const match = part.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
  if (!match) throw new Error('Fuseau horaire Europe/Paris indisponible.');
  return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] ?? 0)) * 60_000;
}

/** Start of the selected calendar period in Paris, including DST. */
export function pilotagePeriodStart(period: PilotagePeriod, now = new Date()): string {
  const day = parisDay.format(now);
  const localMidnight = new Date(day + 'T00:00:00Z');
  if (period === 'week') localMidnight.setUTCDate(localMidnight.getUTCDate() - ((localMidnight.getUTCDay() + 6) % 7));
  if (period === 'month') localMidnight.setUTCDate(1);
  const utc = localMidnight.getTime();
  const first = utc - offsetAt(localMidnight);
  return new Date(utc - offsetAt(new Date(first))).toISOString();
}

async function pages<T>(read: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await read(from, from + PAGE_SIZE - 1);
    if (error || data === null) throw new Error(error?.message ?? 'Données commerciales indisponibles.');
    const page = data as T[];
    all.push(...page);
    if (page.length < PAGE_SIZE) return all;
  }
}

async function resultsForCalls(workspaceId: string, ids: readonly string[]): Promise<ResultTrace[]> {
  const unique = [...new Set(ids)];
  const groups = Array.from({ length: Math.ceil(unique.length / CHUNK_SIZE) }, (_, i) =>
    unique.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
  return (await Promise.all(groups.map(group => pages<ResultTrace>((from, to) => supabase.from('activities')
    .select('entity_id,description,created_at')
    .eq('workspace_id', workspaceId).eq('action', 'call_result_declared').eq('entity_type', 'communication')
    .in('entity_id', group).order('id', { ascending: true }).range(from, to))))).flat();
}

/** Keep actual calls separate from CRM button clicks, even on the same lead. */
export function aggregatePilotage(rows: readonly Row[], results: readonly ResultTrace[]): PilotageStats {
  const launch = new Set(rows.filter(r => r.type === 'call_outbound' && r.provider === 'manual_call' && r.status === 'pending').map(r => r.id));
  const sms = new Set(rows.filter(r => r.type === 'sms_outbound' && r.provider === 'manual_sms' && r.status === 'sent').map(r => r.id));
  const manual = {
    launched: launch.size,
    results: new Set(results.flatMap(r => r.entity_id && launch.has(r.entity_id) ? [r.entity_id] : [])).size,
    sms: sms.size,
  };
  const seen = new Set<string>();
  const inbound = { received: 0, answered: 0, missed: 0 };
  const outbound = { placed: 0, answered: 0 };
  let talkSeconds: number | null = 0;
  for (const row of rows) {
    if (row.provider !== 'onoff' || seen.has(row.id)) continue;
    if (row.type === 'call_outbound') {
      outbound.placed++;
      if (row.status === 'answered') outbound.answered++;
    } else if (row.type === 'call_missed' || row.type === 'call_inbound') {
      inbound.received++;
      if (row.type === 'call_missed' || row.status === 'missed') inbound.missed++;
      else if (row.status === 'answered') inbound.answered++;
    } else continue;
    seen.add(row.id);
    if (row.type !== 'call_missed' && row.status === 'answered' && talkSeconds !== null) {
      talkSeconds = row.duration_seconds == null ? null : talkSeconds + row.duration_seconds;
    }
  }
  if (!seen.size) return { ...manual, inbound: null };
  return { ...manual, inbound, outbound, talkSeconds };
}

export async function fetchPilotageStats(workspaceId: string, period: PilotagePeriod): Promise<PilotageStats> {
  const now = new Date();
  const rows = await pages<Row>((from, to) => supabase.from('communications')
    .select('id,lead_id,type,provider,status,duration_seconds')
    .eq('workspace_id', workspaceId)
    .or('and(direction.eq.outbound,provider.in.(manual_call,manual_sms)),and(provider.eq.onoff,type.in.(call_inbound,call_outbound,call_missed))')
    .gte('created_at', pilotagePeriodStart(period, now))
    .lte('created_at', now.toISOString()).order('id', { ascending: true }).range(from, to));
  const results = await resultsForCalls(workspaceId, rows.filter(r => r.provider === 'manual_call' && r.type === 'call_outbound').map(r => r.id));
  return aggregatePilotage(rows, results);
}

export interface PilotageDetail {
  lead: {
    id: string; first_name: string | null; last_name: string | null; city: string | null;
    phone: string | null; insurance: string | null; acquisition_source: string | null;
    source: string; glass_type: string | null; vehicle_make: string | null; vehicle_model: string | null;
  };
  history: { id: string; label: string; detail: string | null; created_at: string }[];
}
type HistoryRow = Row & { content: string | null; created_at: string };

export async function fetchPilotageDetail(workspaceId: string, leadId: string): Promise<PilotageDetail> {
  const [detail, history] = await Promise.all([
    supabase.from('leads').select('id,first_name,last_name,city,phone,insurance,acquisition_source,source,glass_type,vehicle_make,vehicle_model')
      .eq('workspace_id', workspaceId).eq('id', leadId).is('archived_at', null).maybeSingle(),
    supabase.from('communications').select('id,lead_id,type,provider,status,content,created_at')
      .eq('workspace_id', workspaceId).eq('lead_id', leadId)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(5),
  ]);
  if (detail.error || !detail.data || history.error || history.data === null) {
    throw new Error(detail.error?.message ?? history.error?.message ?? 'Fiche indisponible.');
  }
  const rows = history.data as HistoryRow[];
  const resultRows = await resultsForCalls(workspaceId, rows.filter(r => r.provider === 'manual_call' && r.type === 'call_outbound').map(r => r.id));
  const latest = new Map<string, ResultTrace>();
  for (const result of resultRows) if (result.entity_id && (!latest.has(result.entity_id) || latest.get(result.entity_id)!.created_at < result.created_at)) latest.set(result.entity_id, result);
  return {
    lead: detail.data as PilotageDetail['lead'],
    history: rows.map(row => {
      const isCall = row.type === 'call_outbound' && row.provider === 'manual_call';
      const isSms = row.type === 'sms_outbound' && row.provider === 'manual_sms';
      const label = isCall ? 'Appel lancé' : isSms ? 'SMS envoyé (déclaré)'
        : row.provider === 'demo' ? 'Trace CRM non vérifiée'
        : ({ call_outbound: 'Appel sortant', call_inbound: 'Appel entrant', call_missed: 'Appel manqué',
          sms_outbound: 'SMS sortant', sms_inbound: 'SMS entrant', email_outbound: 'Email sortant',
          email_inbound: 'Email entrant', voicemail: 'Messagerie', note: 'Note' } as Record<string, string>)[row.type] ?? 'Échange';
      return { id: row.id, label, detail: isCall ? latest.get(row.id)?.description ?? 'Résultat non renseigné' : row.content, created_at: row.created_at };
    }),
  };
}
