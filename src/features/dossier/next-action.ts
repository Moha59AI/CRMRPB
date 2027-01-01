import type { Lead, Task } from '@/types';

export function nextDossierAction(lead: Pick<Lead,'next_action_at'>, tasks: readonly Pick<Task,'id'|'status'|'due_at'|'title'|'type'>[]) {
  const candidates: { at:string; label:string; source:'lead'|'task' }[]=[];
  if (lead.next_action_at) candidates.push({at:lead.next_action_at,label:'Relance',source:'lead'});
  for (const task of tasks) {
    if (task.due_at && ['pending','in_progress'].includes(task.status) &&
      ['call','sms','email','follow_up','document'].includes(task.type)) candidates.push({at:task.due_at,label:task.title,source:'task'});
  }
  return candidates.filter(c=>Number.isFinite(Date.parse(c.at))).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at) || Number(b.source==='task')-Number(a.source==='task'))[0] ?? null;
}
