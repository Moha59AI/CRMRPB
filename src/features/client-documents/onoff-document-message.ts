import { documentReminderMessage } from './document-reminder-message.ts';
import type { ClientDocumentItem } from '@/services/client-documents-service';

export type DocumentSmsTarget = {
  leadId: string;
  name: string;
  phone: string;
  kind: 'request' | 'followup' | 'reminder' | 'link';
  requestId?: string;
  existingLink?: { request_id: string; url: string; expires_at: string };
};

export function documentSmsPhone(raw?: string | null): string {
  const clean = (raw ?? '').replace(/[\s.()/\u202a\u202c-]/g, '').replace(/^00/, '+');
  const french = clean.match(/^(?:0|\+?330?)([67]\d{8})$/);
  if (french) return '+33' + french[1];
  if (/^\+(?!33)[1-9]\d{6,14}$/.test(clean)) return clean;
  throw new Error('Vérifiez le numéro de mobile du client avant de préparer le lien.');
}

export function documentSmsMessage(
  kind: DocumentSmsTarget['kind'], firstName: string | null, url: string, items: ClientDocumentItem[],
) {
  if (!/^https:\/\/crm\.relaisparebrise\.fr\/d\/(?:[A-Za-z0-9_-]{24}|[0-9a-f]{64})$/.test(url)) {
    throw new Error('Lien de dépôt non valide. Vérifiez la demande documentaire.');
  }
  const first = firstName?.trim().replace(/\s+/g, ' ');
  const name = first && /^[\p{L}\p{M} ’'-]{1,40}$/u.test(first) ? first : '';
  if (kind === 'reminder' || (kind === 'followup' && items.length)) {
    return documentReminderMessage({ first_name: name }, url, items);
  }
  const greeting = name ? `Bonjour ${name},` : 'Bonjour,';
  const docs = kind === 'request' ? 'votre carte grise et votre attestation d’assurance' : 'vos documents';
  return `${greeting} pour votre dossier pare-brise, merci de déposer ${docs} ici : ${url} — Relais Pare-Brise`;
}
