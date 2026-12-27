import { supabase } from '@/lib/supabase';
import { CONTROL_ACTIVE_STATUSES, CONTROL_TASK_TYPES, type ControlLead, type ControlTask, type ControlAppointment, type ControlOwner } from './commercial-control-model';

const PAGE_SIZE = 500;
const CHUNK_SIZE = 80;
export const CONTROL_QUERY_KEY = ['commercial-control'] as const;

async function pages<T>(read: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await read(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}
function chunks(values: string[]): string[][] {
  const unique = [...new Set(values)];
  return Array.from({ length: Math.ceil(unique.length / CHUNK_SIZE) }, (_,i) => unique.slice(i * CHUNK_SIZE, (i+1) * CHUNK_SIZE));
}
function dedup<T extends { id: string }>(rows: T[]): T[] {
  return [...new Map(rows.map(row => [row.id, row])).values()];
}

/** Read-only, authenticated client and existing RLS; no privileged RPC, no mutations.
 * Only active commercial leads and their related actions are fetched. */
export async function fetchCommercialControl(workspaceId: string) {
  const leads = await pages<ControlLead>((from,to) => supabase.from('leads')
    .select('id,affaire_id,first_name,last_name,city,vehicle_make,vehicle_model,status,assigned_user_id,next_action_at,duplicate_flagged,archived_at,arrive_le')
    .eq('workspace_id',workspaceId).is('archived_at',null).in('status',[...CONTROL_ACTIVE_STATUSES])
    .order('id',{ascending:true}).range(from,to));
  const candidates = leads.filter(l => !l.duplicate_flagged);
  const leadIds = chunks(candidates.map(l=>l.id));
  const affaireIds = chunks(candidates.flatMap(l=>l.affaire_id ? [l.affaire_id] : []));
  const assignedIds = chunks(candidates.flatMap(l=>l.assigned_user_id ? [l.assigned_user_id] : []));
  const [tasks, byLead, byAffaire, owners] = await Promise.all([
    Promise.all(leadIds.map(ids => pages<ControlTask>((from,to) => supabase.from('tasks')
      .select('id,lead_id,type,status,due_at,assigned_user_id')
      .eq('workspace_id',workspaceId).in('lead_id',ids).in('status',['pending','in_progress']).in('type',[...CONTROL_TASK_TYPES])
      .order('id',{ascending:true}).range(from,to)))),
    Promise.all(leadIds.map(ids => pages<ControlAppointment>((from,to) => supabase.from('appointments')
      .select('id,lead_id,affaire_id,type,status,start_time')
      .eq('workspace_id',workspaceId).in('lead_id',ids).eq('type','intervention').in('status',['scheduled','confirmed','completed'])
      .order('id',{ascending:true}).range(from,to)))),
    Promise.all(affaireIds.map(ids => pages<ControlAppointment>((from,to) => supabase.from('appointments')
      .select('id,lead_id,affaire_id,type,status,start_time')
      .eq('workspace_id',workspaceId).in('affaire_id',ids).eq('type','intervention').in('status',['scheduled','confirmed','completed'])
      .order('id',{ascending:true}).range(from,to)))),
    Promise.all(assignedIds.map(ids => pages<ControlOwner>((from,to) => supabase.from('profiles')
      .select('id,first_name,last_name').eq('workspace_id',workspaceId).in('id',ids)
      .order('id',{ascending:true}).range(from,to)))),
  ]);
  return { leads, tasks: dedup(tasks.flat()), appointments: dedup([...byLead.flat(),...byAffaire.flat()]), owners: dedup(owners.flat()) };
}
