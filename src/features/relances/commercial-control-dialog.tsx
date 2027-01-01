import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CalendarClock, Clock3, ListChecks, Loader2, RefreshCw, ShieldCheck, UserRound } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { fondDepuis } from '@/features/dossier/dossier-constants';
import { useAuth } from '@/features/auth/auth-context';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { buildCommercialControl, canViewCommercialControl, matchesControlFilter, type ControlFilter, type ControlRow } from './commercial-control-model';
import { CONTROL_QUERY_KEY, fetchCommercialControl } from './commercial-control-service';

const statusLabels: Record<string,string> = {
  new: 'Nouveau', to_call: 'À appeler', calling: 'Appel en cours', nrp: 'Ne répond pas', interested: 'Intéressé',
  documents_requested: 'Pièces demandées', documents_received: 'Pièces reçues', onify_processing: 'Onify en cours',
};
const dateFormat = new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const deadlines = { overdue:'Action en retard', today:'Action aujourd’hui', missing:'Sans échéance', upcoming:'Action planifiée' } as const;

export function CommercialControlLauncher() {
  const { profile } = useAuth();
  const [open,setOpen] = useState(false);
  if (!profile || !canViewCommercialControl(profile.role)) return null;
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button variant="outline" className="min-h-10 rounded-xl gap-2"><ListChecks className="size-4 shrink-0" aria-hidden /><span>Contrôle commercial</span></Button></DialogTrigger>
    <DialogContent className="sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>Centre de contrôle commercial</DialogTitle>
        <DialogDescription>Les fiches commerciales à sécuriser, sans modification automatique.</DialogDescription>
      </DialogHeader>
      {open && <CommercialControlContent key={`${profile.workspace_id}:${profile.id}`} workspaceId={profile.workspace_id} profileId={profile.id} close={() => setOpen(false)} />}
    </DialogContent>
  </Dialog>;
}

export function CommercialControlContent({ workspaceId,profileId,close }: {workspaceId:string; profileId:string; close:()=>void}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [filter,setFilter] = useState<ControlFilter>('issues');
  const [limit,setLimit] = useState(12);
  const q = useQuery({ queryKey:[...CONTROL_QUERY_KEY,workspaceId,profileId],
    queryFn:()=>fetchCommercialControl(workspaceId), staleTime:0, refetchOnMount:'always', refetchInterval:60_000, retry:1 });
  const report = useMemo(()=>q.data ? buildCommercialControl(q.data.leads,q.data.tasks,q.data.appointments,q.data.owners,new Date(q.dataUpdatedAt)) : null,[q.data,q.dataUpdatedAt]);
  if (q.isPending) return <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="size-5 animate-spin" />Analyse des fiches et tâches…</div>;
  if (q.isError || !report) return <div role="alert" className="space-y-3 rounded-xl border border-urgent/30 bg-urgent-soft p-4"><p className="text-sm font-semibold">Contrôle indisponible</p><p className="text-xs">Les données n’ont pas pu être vérifiées. Aucun compteur à zéro n’est affiché par défaut.</p><Button variant="outline" onClick={()=>void q.refetch()}>Réessayer</Button></div>;
  const filters = [
    {key:'missing',label:'Sans échéance',icon:CalendarClock,tone:'text-due'},
    {key:'overdue',label:'En retard',icon:AlertTriangle,tone:'text-urgent'},
    {key:'unassigned',label:'Sans responsable',icon:UserRound,tone:'text-due'},
    {key:'today',label:'Aujourd’hui',icon:Clock3,tone:'text-primary'},
  ] as const;
  const visible = report.rows.filter(row=>matchesControlFilter(row,filter));
  function choose(value:ControlFilter) { setFilter(value);setLimit(12); }
  return <div className="space-y-4 min-w-0">
    <div className="rounded-2xl bg-primary p-4 text-primary-foreground">
      <div className="flex items-start justify-between gap-2">
        <div><p className="text-xs font-medium opacity-85">Fiches à sécuriser / à traiter</p><p className="mt-1 text-3xl font-bold tabular-nums">{report.counts.issues} <span className="text-lg opacity-80">/ {report.counts.all}</span></p></div>
        <Button size="icon" variant="outline" aria-label="Actualiser le contrôle" className="shrink-0 rounded-xl bg-transparent border-white/40 text-inherit hover:bg-white/10" onClick={()=>void q.refetch()} disabled={q.isFetching}><RefreshCw className={cn('size-4',q.isFetching&&'animate-spin')} /></Button>
      </div>
      <p className="mt-2 text-[11px] opacity-90">Dernière lecture : {dateFormat.format(new Date(q.dataUpdatedAt))}. Les catégories peuvent se chevaucher.</p>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {filters.map(({key,label,icon:Icon,tone})=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>choose(key)}
        className={cn('min-w-0 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring',filter===key&&'border-primary bg-primary/5')}>
        <Icon className={cn('size-4',tone)} aria-hidden /><p className="mt-1 text-xl font-bold tabular-nums">{report.counts[key]}</p><p className="text-xs font-medium break-words">{label}</p>
      </button>)}
    </div>
    <div className="flex flex-wrap gap-2" aria-label="Périmètre du contrôle">
      <Button variant={filter==='issues'?'default':'outline'} size="sm" onClick={()=>choose('issues')} className="rounded-full">À sécuriser · {report.counts.issues}</Button>
      <Button variant={filter==='all'?'default':'outline'} size="sm" onClick={()=>choose('all')} className="rounded-full">Toutes les fiches · {report.counts.all}</Button>
    </div>
    <details className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground"><summary className="cursor-pointer font-medium">Comment les indicateurs sont calculés</summary><p className="mt-2 leading-relaxed">Prospects avant intervention : échéance du lead ou d’une tâche commerciale ouverte. Les tâches terminées, dossiers archivés, perdus et interventions déjà planifiées/terminées sont exclus. Le responsable de tâche ne remplace pas l’attribution de la fiche. Une fiche est comptée une seule fois dans le total.</p></details>
    {(report.duplicateCount>0 || report.interventionCount>0) && <p className="rounded-lg bg-muted p-3 text-xs">Exclusions : {report.duplicateCount} doublon(s) signalé(s), {report.interventionCount} intervention(s) déjà enregistrée(s).</p>}
    <div aria-live="polite" className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{visible.length} fiche(s) dans cette vue</h3></div>
    {visible.length ? <ul className="space-y-2">{visible.slice(0,limit).map(row=><ControlCard key={row.lead.id} row={row} open={()=>{close();navigate(`/interventions/${row.lead.id}`, { state: { background: fondDepuis(location) } });}} />)}</ul> : <div className="rounded-xl border border-border p-6 text-center"><ShieldCheck className="mx-auto size-6 text-done" /><p className="mt-2 text-sm font-medium">Aucune fiche dans ce filtre</p></div>}
    {visible.length>limit && <Button variant="outline" className="w-full rounded-xl" onClick={()=>setLimit(n=>n+20)}>Afficher la suite ({visible.length-limit})</Button>}
  </div>;
}

function ControlCard({row,open}:{row:ControlRow;open:()=>void}) {
  const {lead}=row;
  const name=[lead.first_name,lead.last_name].filter(Boolean).join(' ')||'Fiche sans nom';
  const car=[lead.vehicle_make,lead.vehicle_model].filter(Boolean).join(' ');
  return <li className="min-w-0 rounded-xl border border-border bg-card p-3">
    <div className="flex min-w-0 items-start justify-between gap-2">
      <div className="min-w-0"><p className="break-words font-semibold text-sm">{name}</p><p className="break-words text-xs text-muted-foreground">{[car,lead.city,statusLabels[lead.status]??lead.status].filter(Boolean).join(' · ')}</p></div>
      <Button size="sm" variant="outline" className="shrink-0 rounded-lg min-h-9" onClick={open} aria-label={`Ouvrir la fiche ${name}`}>Fiche <ArrowRight className="size-4" aria-hidden /></Button>
    </div>
    <div className="mt-2 flex flex-wrap gap-1">
      <Badge variant="secondary" className={cn('rounded-md text-[10px]',row.deadline==='overdue'?'bg-urgent-soft text-urgent':row.deadline==='missing'?'bg-due-soft text-due':'bg-muted text-foreground')}>{deadlines[row.deadline]}</Badge>
      {!row.ownerLabel && <Badge variant="secondary" className="rounded-md bg-due-soft text-due text-[10px]">Sans responsable fiche</Badge>}
    </div>
    <p className="mt-2 text-xs text-muted-foreground">{row.actionAt ? `Échéance : ${dateFormat.format(new Date(row.actionAt))}` : row.pendingTasks ? 'Tâche ouverte sans date' : 'Aucune échéance enregistrée'}{row.pendingTasks ? ` · ${row.pendingTasks} tâche(s) ouverte(s)` : ' · aucune tâche commerciale ouverte'}</p>
    <p className="mt-1 text-xs text-muted-foreground">{row.ownerLabel ? `Responsable : ${row.ownerLabel}` : row.taskOwnerAssigned ? 'Tâche attribuée, fiche sans responsable' : 'Responsable fiche non renseigné'}</p>
  </li>;
}
