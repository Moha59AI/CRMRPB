// Notes, activites, communications et notifications

import { supabase } from '@/lib/supabase';
import type { Note, Activity, Communication, SmsTemplate, Notification } from '@/types';
import { getWorkspaceId } from '@/services/workspace';

export async function fetchNotes(params: { leadId?: string; caseId?: string; contactId?: string }): Promise<Note[]> {
  let query = supabase.from('notes').select('*').order('created_at', { ascending: false });
  if (params.leadId) query = query.eq('lead_id', params.leadId);
  if (params.caseId) query = query.eq('case_id', params.caseId);
  if (params.contactId) query = query.eq('contact_id', params.contactId);
  const { data, error } = await query.limit(100);
  if (error) throw new Error(error.message);
  return (data as Note[]) ?? [];
}

export async function createNote(note: Partial<Note>): Promise<{ error: string | null; note: Note | null }> {
  const wsId = await getWorkspaceId();
  const { data: userData } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('notes')
    .insert({ ...note, workspace_id: wsId, user_id: userData.user?.id ?? null })
    .select('*')
    .maybeSingle();
  if (error) return { error: error.message, note: null };
  return { error: null, note: data as Note };
}

/**
 * Relais Pare-Brise counts opening the native SMS composer as a declared
 * commercial send and opening the dialer as a launched call. Neither gives
 * proof of network delivery or an answered call. Email drafts remain notes.
 */
export async function journaliserPreparationContact(params: {
  leadId?: string | null;
  contactId?: string | null;
  type: 'call_outbound' | 'sms_outbound' | 'email_outbound';
  contenu: string;
  telephone?: string | null;
}): Promise<string | null> {
  if (params.type === 'sms_outbound' || params.type === 'call_outbound') {
    if (!params.leadId && !params.contactId && !params.telephone) return null;
    const sms = params.type === 'sms_outbound';
    const texte = params.contenu.trim() || (sms ? 'SMS depuis le CRM' : 'Appel depuis le CRM');
    const { error, comm } = await createCommunication({
      lead_id: params.leadId ?? null,
      contact_id: params.contactId ?? null,
      type: params.type,
      direction: 'outbound',
      status: sms ? 'sent' : 'pending',
      content: !params.leadId && !params.contactId && params.telephone
        ? `Destination : ${params.telephone} — ${texte}` : texte,
    }, sms ? 'manual_sms' : 'manual_call');
    if (error || !comm) throw new Error(error ?? (sms
      ? 'Le SMS déclaré n’a pas pu être journalisé.'
      : 'L’appel lancé n’a pas pu être journalisé.'));
    return comm.id;
  }
  if (!params.leadId && !params.contactId) return null;
  const { error, note } = await createNote({
    lead_id: params.leadId ?? null,
    contact_id: params.contactId ?? null,
    content: ['Email préparé — envoi non vérifié', params.contenu.trim()].filter(Boolean).join(' : '),
  });
  if (error || !note) throw new Error(error ?? 'La préparation n’a pas pu être journalisée.');
  return null;
}

export async function fetchActivities(params: { limit?: number }): Promise<Activity[]> {
  let query = supabase.from('activities').select('*').order('created_at', { ascending: false });
  if (params.limit) query = query.limit(params.limit);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data as Activity[]) ?? [];
}

export async function createActivity(activity: Partial<Activity>): Promise<void> {
  const wsId = await getWorkspaceId();
  const { data: userData } = await supabase.auth.getUser();
  const { error } = await supabase
    .from('activities')
    .insert({ ...activity, workspace_id: wsId, user_id: userData.user?.id ?? null });
  if (error) throw new Error(error.message);
}

export async function fetchCommunications(params: {
  leadId?: string;
  caseId?: string;
  contactId?: string;
  type?: string;
}): Promise<Communication[]> {
  let query = supabase.from('communications').select('*').order('created_at', { ascending: false });
  if (params.leadId) query = query.eq('lead_id', params.leadId);
  if (params.caseId) query = query.eq('case_id', params.caseId);
  if (params.contactId) query = query.eq('contact_id', params.contactId);
  if (params.type && params.type !== 'all') query = query.eq('type', params.type);
  const { data, error } = await query.limit(200);
  if (error) throw new Error(error.message);
  return (data as Communication[]) ?? [];
}

export async function createCommunication(comm: Partial<Communication>, provider: 'demo' | 'manual_sms' | 'manual_call' = 'demo'): Promise<{ error: string | null; comm: Communication | null }> {
  const wsId = await getWorkspaceId();
  const { data: userData } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('communications')
    .insert({ ...comm, workspace_id: wsId, user_id: userData.user?.id ?? null, provider })
    .select('*')
    .maybeSingle();
  if (error) return { error: error.message, comm: null };
  return { error: null, comm: data as Communication };
}

// ============ SMS_TEMPLATES ============

export async function fetchSmsTemplates(): Promise<SmsTemplate[]> {
  const { data, error } = await supabase
    .from('sms_templates')
    .select('*')
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data as SmsTemplate[]) ?? [];
}

export async function createSmsTemplate(name: string, content: string, category: string): Promise<{ error: string | null }> {
  const wsId = await getWorkspaceId();
  const { error } = await supabase
    .from('sms_templates')
    .insert({ name, content, category, workspace_id: wsId });
  return { error: error?.message ?? null };
}

export async function fetchNotifications(): Promise<Notification[]> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user?.id) return [];
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userData.user.id)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return (data as Notification[]) ?? [];
}

export async function markNotificationRead(id: string): Promise<void> {
  await supabase.from('notifications').update({ read: true }).eq('id', id);
}
