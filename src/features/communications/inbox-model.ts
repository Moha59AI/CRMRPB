import type { Communication, Contact, Lead } from '../../types/index.ts';

// A thread is an observational grouping, never a reassignment of a record. In
// particular, an unlinked number is not merged into a contact merely because
// their phone numbers happen to match, nor are hidden callers merged together.
export type InboxThread = {
  key: string;
  contactId: string | null;
  leadIds: string[];
  name: string;
  phone: string | null;
  details: string[];
  events: Communication[];
};

const person = (p?: Pick<Contact, 'first_name' | 'last_name'> | null) =>
  p ? [p.first_name, p.last_name].filter(Boolean).join(' ').trim() : '';

export function verifiedOnoffPhone(c: Communication): string | null {
  if (c.provider !== 'onoff') return null;
  // The ingestion adapter emits exactly this subject. Never extract a number
  // from free-text notes or SMS bodies (which could refer to someone else).
  const match = c.subject?.match(/^Onoff · (?:SMS|Appel manqué|Appel reçu|Appel sortant|Message vocal) · (0[1-9]\d{8}|\+[1-9]\d{5,14})$/u);
  return match?.[1] ?? null;
}

export function needsManualReview(c: Communication): boolean {
  return c.provider === 'onoff' && c.direction === 'inbound'
    && (c.type === 'sms_inbound' || c.type === 'call_missed' || c.type === 'voicemail');
}

export function groupInbox(
  events: readonly Communication[], contacts: readonly Contact[], leads: readonly Lead[], workspaceId: string,
): InboxThread[] {
  const contactsById = new Map(contacts.filter(c => c.workspace_id === workspaceId).map(c => [c.id, c]));
  const leadsById = new Map(leads.filter(l => l.workspace_id === workspaceId).map(l => [l.id, l]));
  const groups = new Map<string, InboxThread>();
  const seen = new Set<string>();
  for (const c of [...events].sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))) {
    if (c.workspace_id !== workspaceId || c.type.startsWith('email') || seen.has(c.id)) continue;
    seen.add(c.id);
    const lead = c.lead_id ? leadsById.get(c.lead_id) : undefined;
    const contactId = c.contact_id ?? lead?.contact_id ?? null;
    // Contradictory link: preserve the recorded contact, without exposing a
    // different lead's information in that thread.
    const compatibleLead = lead && (!contactId || !lead.contact_id || contactId === lead.contact_id) ? lead : undefined;
    const contact = contactId ? contactsById.get(contactId) : undefined;
    const phone = verifiedOnoffPhone(c);
    const key = `${workspaceId}:${contactId ? `contact:${contactId}` : c.lead_id ? `lead:${c.lead_id}` : c.case_id ? `case:${c.case_id}` : phone ? `number:${phone}` : `event:${c.id}`}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key, contactId: contact?.id ?? null, leadIds: [], name: person(contact) || person(compatibleLead) || phone || (contactId || c.lead_id || c.case_id ? 'Fiche associée' : 'Numéro non identifié'),
        phone: phone ?? contact?.phone ?? compatibleLead?.phone ?? null, details: [], events: [],
      };
      groups.set(key,g);
    }
    if (compatibleLead && !g.leadIds.includes(compatibleLead.id)) {
      g.leadIds.push(compatibleLead.id);
      const detail = [compatibleLead.vehicle_registration, compatibleLead.vehicle_make, compatibleLead.vehicle_model, compatibleLead.onify_reference].filter(Boolean).join(' · ');
      if (detail && !g.details.includes(detail)) g.details.push(detail);
    }
    g.events.push(c);
  }
  return [...groups.values()];
}

export function inboxQueryMatches(thread: InboxThread, query: string): boolean {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const wanted = fold(query.trim());
  if (!wanted) return true;
  const hay = fold([thread.name, thread.phone, ...thread.details].filter(Boolean).join(' '));
  const compact = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu,'');
  if (hay.includes(wanted) || (compact(wanted) && compact(hay).includes(compact(wanted)))) return true;
  const phone = thread.phone?.replace(/\D/g,'');
  const input = query.replace(/\D/g,'');
  if (/^[+\d\s().-]+$/.test(query) && input.length >= 5 && phone) {
    const canonical = (p: string) => p.startsWith('0033') ? '0'+p.slice(4) : p.startsWith('33') ? '0'+p.slice(2) : p;
    return canonical(phone).includes(canonical(input));
  }
  return false;
}
