import { supabase } from '@/lib/supabase';
import type { Lead } from '@/types';

export const LEAD_STAFF_QUOTES_BUCKET = 'lead-staff-quotes';
const MAX_BYTES = 12 * 1024 * 1024;

export interface LeadStaffQuote {
  id: string;
  storage_path: string;
  original_name: string;
  size_bytes: number;
  created_at: string;
}

export async function fetchLeadStaffQuotes(leadId: string): Promise<LeadStaffQuote[]> {
  const { data, error } = await supabase.from('lead_staff_quotes')
    .select('id,storage_path,original_name,size_bytes,created_at')
    .eq('lead_id', leadId).order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as LeadStaffQuote[];
}

export async function uploadLeadStaffQuote(lead: Pick<Lead, 'id' | 'workspace_id'>, file: File) {
  if (file.type !== 'application/pdf' || !/\.pdf$/i.test(file.name)
    || file.name.length > 255 || file.size < 5 || file.size > MAX_BYTES
    || await file.slice(0, 5).text() !== '%PDF-') {
    throw new Error('Choisissez un PDF valide de moins de 12 Mo.');
  }
  const id = crypto.randomUUID();
  const path = `${lead.workspace_id}/${lead.id}/${id}.pdf`;
  const bucket = supabase.storage.from(LEAD_STAFF_QUOTES_BUCKET);
  const { error: uploadError } = await bucket.upload(path, file, {
    contentType: 'application/pdf', upsert: false,
  });
  if (uploadError) throw new Error(uploadError.message);

  const { error } = await supabase.from('lead_staff_quotes').insert({
    id, lead_id: lead.id, workspace_id: lead.workspace_id, storage_path: path,
    original_name: file.name, size_bytes: file.size,
  });
  if (!error) return;
  // A timeout may happen after a successful insert: check the stable id
  // before deleting an orphan. Never remove an indexed file.
  const existing = await supabase.from('lead_staff_quotes').select('id').eq('id', id).maybeSingle();
  if (existing.data) return;
  if (!existing.error) await bucket.remove([path]);
  throw new Error(error.message);
}

export async function createLeadStaffQuotePreviewUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(LEAD_STAFF_QUOTES_BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw new Error(error?.message ?? 'Aperçu indisponible.');
  return data.signedUrl;
}
