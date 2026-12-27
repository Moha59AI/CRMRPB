import type { Appointment, Lead, LeadStatus, Task, UserRole } from '@/types';

export const CONTROL_ACTIVE_STATUSES = [
  'new', 'to_call', 'calling', 'nrp', 'interested',
  'documents_requested', 'documents_received', 'onify_processing',
] as const satisfies readonly LeadStatus[];
export const CONTROL_TASK_TYPES = ['call', 'sms', 'email', 'follow_up', 'document'] as const;
export type ControlLead = Pick<Lead, 'id' | 'affaire_id' | 'first_name' | 'last_name' | 'city' | 'vehicle_make' | 'vehicle_model' | 'status' | 'assigned_user_id' | 'next_action_at' | 'duplicate_flagged' | 'archived_at' | 'arrive_le'>;
export type ControlTask = Pick<Task, 'id' | 'lead_id' | 'type' | 'status' | 'due_at' | 'assigned_user_id'>;
export type ControlAppointment = Pick<Appointment, 'id' | 'lead_id' | 'affaire_id' | 'type' | 'status' | 'start_time'>;
export interface ControlOwner { id: string; first_name: string | null; last_name: string | null }
export type ControlDeadline = 'overdue' | 'today' | 'upcoming' | 'missing';
export type ControlFilter = 'issues' | 'missing' | 'overdue' | 'today' | 'unassigned' | 'all';
export interface ControlRow {
  lead: ControlLead;
  deadline: ControlDeadline;
  actionAt: string | null;
  pendingTasks: number;
  ownerLabel: string | null;
  taskOwnerAssigned: boolean;
}
export interface ControlReport {
  rows: ControlRow[];
  duplicateCount: number;
  interventionCount: number;
  counts: Record<ControlFilter, number>;
}
const dayInParis = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
const statuses = new Set<string>(CONTROL_ACTIVE_STATUSES);
const taskTypes = new Set<string>(CONTROL_TASK_TYPES);
export function canViewCommercialControl(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'manager';
}
function timestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const n = new Date(value).getTime();
  return Number.isFinite(n) ? n : null;
}

export function buildCommercialControl(leads: readonly ControlLead[], tasks: readonly ControlTask[], appointments: readonly ControlAppointment[], owners: readonly ControlOwner[], now = new Date()): ControlReport {
  const relevantAppointments = appointments.filter(a => a.type === 'intervention' && ['scheduled', 'confirmed', 'completed'].includes(a.status));
  // An existing intervention, even if the lead status was not updated, is
  // not a commercial prospect to chase again. Match exact IDs only.
  const scheduledLeadIds = new Set(relevantAppointments.flatMap(a => a.lead_id ? [a.lead_id] : []));
  const scheduledAffaires = new Set(relevantAppointments.flatMap(a => a.affaire_id ? [a.affaire_id] : []));
  const tasksByLead = new Map<string, ControlTask[]>();
  const seenTasks = new Set<string>();
  for (const task of tasks) {
    if (!task.lead_id || seenTasks.has(task.id) || !taskTypes.has(task.type) || !['pending','in_progress'].includes(task.status)) continue;
    seenTasks.add(task.id);
    const list = tasksByLead.get(task.lead_id) ?? [];
    list.push(task);
    tasksByLead.set(task.lead_id, list);
  }
  const ownerLabels = new Map(owners.map(o => [o.id, [o.first_name, o.last_name].filter(Boolean).join(' ').trim() || 'Responsable attribué']));
  let duplicateCount = 0, interventionCount = 0;
  const rows: ControlRow[] = [];
  const seenLeads = new Set<string>();
  for (const lead of leads) {
    if (seenLeads.has(lead.id) || lead.archived_at || !statuses.has(lead.status)) continue;
    seenLeads.add(lead.id);
    if (lead.duplicate_flagged) { duplicateCount++; continue; }
    if (scheduledLeadIds.has(lead.id) || (lead.affaire_id && scheduledAffaires.has(lead.affaire_id))) { interventionCount++; continue; }
    const leadTasks = tasksByLead.get(lead.id) ?? [];
    const dates = [lead.next_action_at, ...leadTasks.map(t => t.due_at)]
      .flatMap(value => { const time = timestamp(value); return time === null ? [] : [time]; });
    const first = dates.length ? Math.min(...dates) : null;
    const deadline: ControlDeadline = first === null ? 'missing' : first < now.getTime() ? 'overdue' : dayInParis.format(new Date(first)) === dayInParis.format(now) ? 'today' : 'upcoming';
    rows.push({
      lead, deadline, actionAt: first === null ? null : new Date(first).toISOString(),
      pendingTasks: leadTasks.length,
      ownerLabel: lead.assigned_user_id ? ownerLabels.get(lead.assigned_user_id) ?? 'Responsable attribué' : null,
      taskOwnerAssigned: leadTasks.some(t => !!t.assigned_user_id),
    });
  }
  const priority: Record<ControlDeadline, number> = { overdue: 0, missing: 1, today: 2, upcoming: 3 };
  rows.sort((a,b) => priority[a.deadline] - priority[b.deadline]
    || (timestamp(a.actionAt) ?? Infinity) - (timestamp(b.actionAt) ?? Infinity)
    || Number(!!a.ownerLabel) - Number(!!b.ownerLabel)
    || (timestamp(b.lead.arrive_le) ?? 0) - (timestamp(a.lead.arrive_le) ?? 0)
    || a.lead.id.localeCompare(b.lead.id));
  const counts = { issues: 0, missing: 0, overdue: 0, today: 0, unassigned: 0, all: rows.length };
  for (const row of rows) {
    if (row.deadline !== 'upcoming') counts[row.deadline]++;
    if (!row.ownerLabel) counts.unassigned++;
    if (matchesControlFilter(row,'issues')) counts.issues++;
  }
  return { rows, duplicateCount, interventionCount, counts };
}

export function matchesControlFilter(row: ControlRow, filter: ControlFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'unassigned') return !row.ownerLabel;
  if (filter === 'issues') return row.deadline !== 'upcoming' || !row.ownerLabel;
  return row.deadline === filter;
}
