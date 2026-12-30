import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { AlertCircle, ArrowRight, CalendarDays, CheckCircle2, ClipboardList, Clock3, FileText, Info, Loader2, MessageSquare, Phone, RefreshCw, ShieldCheck, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/auth-context';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { fondDepuis } from '@/features/dossier/dossier-constants';
import { acquisitionSources, isAcquisitionSource } from '@/features/leads/acquisition-source';
import { LIBELLE_VITRAGE, sourceLabels } from '@/features/leads/lead-shared';
import { journaliserPreparationContact } from '@/services/activity-service';
import { enregistrerResultatAppel } from '@/services/relances-service';
import { DialogueResultatAppel, type ChoixResultat } from '@/features/relances/components/dialogue-resultat-appel';
import { resultatParCle } from '@/features/relances/resultat-appel';
import { buildCommercialControl, canViewCommercialControl, matchesControlFilter, type ControlFilter, type ControlRow } from '@/features/relances/commercial-control-model';
import { CONTROL_QUERY_KEY, fetchCommercialControl } from '@/features/relances/commercial-control-service';
import { fetchPilotageDetail, fetchPilotageStats, PILOTAGE_QUERY_KEY, type PilotagePeriod } from './commercial-pilotage-service';

const panel = 'min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-sm';
const periods: Record<PilotagePeriod, string> = { today: 'Aujourd’hui', week: 'Cette semaine', month: 'Ce mois' };
const statusLabels: Record<string, string> = {
  new: 'Nouveau lead', to_call: 'À appeler', calling: 'Appel en cours', nrp: 'Sans réponse',
  interested: 'Intéressé', documents_requested: 'Pièces demandées', documents_received: 'Pièces reçues', onify_processing: 'Onify en cours',
};
const filterLabels: readonly { key: ControlFilter; label: string }[] = [
  { key: 'issues', label: 'À traiter' }, { key: 'overdue', label: 'En retard' },
  { key: 'today', label: 'Aujourd’hui' }, { key: 'missing', label: 'Sans échéance' },
  { key: 'unassigned', label: 'Sans responsable' }, { key: 'all', label: 'Toutes' },
];
const dateTime = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const todayFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' });
const numbers = new Intl.NumberFormat('fr-FR');

function leadName(lead: { first_name: string | null; last_name: string | null }) {
  return [lead.first_name, lead.last_name].filter(Boolean).join(' ').trim() || 'Fiche sans nom';
}
function initials(lead: { first_name: string | null; last_name: string | null }) {
  return [lead.first_name, lead.last_name].flatMap(part => part?.trim() ? [part.trim().charAt(0).toUpperCase()] : []).join('') || '–';
}
function vehicleText(lead: { vehicle_make: string | null; vehicle_model: string | null }) {
  return [lead.vehicle_make, lead.vehicle_model].filter(Boolean).join(' ').trim() || 'Véhicule non renseigné';
}
function sourceText(source: string, acquisition: string | null) {
  if (acquisition) return isAcquisitionSource(acquisition) ? acquisitionSources[acquisition].label : acquisition;
  if (source === 'meta' || source === 'google_ads') return acquisitionSources[source].label;
  return sourceLabels[source] ?? (source || 'Non renseignée');
}
function glassText(value: string | null) {
  return value && Object.prototype.hasOwnProperty.call(LIBELLE_VITRAGE, value) ? LIBELLE_VITRAGE[value as keyof typeof LIBELLE_VITRAGE] : value || 'Vitrage à qualifier';
}
function talkDuration(seconds: number | null | undefined) {
  if (seconds == null) return '—';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return [hours && `${hours} h`, (hours || minutes) && `${minutes} min`, `${seconds % 60} s`].filter(Boolean).join(' ');
}
function formattedDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateTime.format(date) : null;
}

type Tone = 'red' | 'amber' | 'blue' | 'neutral' | 'green';
const toneClasses: Record<Tone, string> = {
  red: 'border-urgent/20 bg-urgent-soft text-urgent',
  amber: 'border-due/20 bg-due-soft text-due',
  blue: 'border-primary/20 bg-primary/10 text-primary',
  neutral: 'border-border bg-muted text-muted-foreground',
  green: 'border-done/20 bg-done-soft text-done',
};

function rowStatus(row: ControlRow): { label: string; tone: Tone } {
  if (row.deadline === 'overdue') return { label: 'Action en retard', tone: 'red' };
  if (row.lead.status === 'documents_requested') return { label: 'Pièces demandées', tone: 'amber' };
  if (row.deadline === 'missing') return { label: 'Sans échéance', tone: 'neutral' };
  if (row.deadline === 'today') return { label: 'Aujourd’hui', tone: 'blue' };
  if (row.lead.status === 'documents_received') return { label: 'Pièces reçues', tone: 'green' };
  return { label: 'Action planifiée', tone: 'blue' };
}
function nextAction(row: ControlRow) {
  if (row.deadline === 'missing') return 'Définir une échéance';
  if (row.deadline === 'overdue') return 'Vérifier l’action en retard';
  if (row.lead.status === 'documents_requested') return 'Vérifier le suivi des pièces';
  if (row.lead.status === 'documents_received') return 'Vérifier la prochaine étape';
  return row.deadline === 'today' ? 'Action prévue aujourd’hui' : 'Action à venir';
}

function StatusPill({ row }: { row: ControlRow }) {
  const { label, tone } = rowStatus(row);
  return <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-semibold leading-tight', toneClasses[tone])}>
    <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden /> <span className="break-words">{label}</span>
  </span>;
}

function KpiCard({ label, value, secondary, icon, tone, note, ratio, loading, error }: {
  label: string; value?: number; secondary?: number; icon: ReactNode; tone: Tone;
  note: ReactNode; ratio?: number; loading?: boolean; error?: boolean;
}) {
  return <article className={cn(panel, 'p-3.5 sm:p-4')}>
    <div className="flex min-w-0 items-center gap-2.5">
      <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg border sm:size-9', toneClasses[tone])}>{icon}</span>
      <h2 className="min-w-0 break-words text-xs font-semibold leading-tight text-muted-foreground sm:text-sm">{label}</h2>
    </div>
    <div className="mt-3 flex min-w-0 flex-wrap items-baseline gap-1.5">
      {loading ? <Skeleton className="h-8 w-14" /> : <p className="text-[30px] font-bold leading-none tracking-tight tabular-nums sm:text-[34px]">
        {error || value === undefined ? '—' : numbers.format(value)}
        {!error && secondary !== undefined && <span className="ml-1 text-sm font-medium tracking-normal text-muted-foreground">/ {numbers.format(secondary)}</span>}
      </p>}
    </div>
    <div className="mt-2 text-[11px] leading-relaxed text-muted-foreground sm:text-xs">
      {error ? 'Non disponible' : note}
    </div>
    {ratio !== undefined && !loading && !error && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Part des appels lancés avec un résultat renseigné" aria-valuenow={Math.min(100, Math.max(0, Math.round(ratio)))} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-done transition-all" style={{ width: `${Math.min(100, Math.max(0, ratio))}%` }} />
    </div>}
  </article>;
}

function QueryError({ title, retry }: { title: string; retry: () => void }) {
  return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-urgent/20 bg-urgent-soft p-3.5">
    <div className="flex min-w-0 items-start gap-2">
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-urgent" aria-hidden />
      <div className="min-w-0"><p className="text-sm font-semibold text-foreground">{title}</p><p className="mt-1 text-xs text-muted-foreground">La lecture a échoué. Les valeurs ne sont pas estimées.</p></div>
    </div>
    <Button size="sm" variant="outline" type="button" onClick={retry}>Réessayer</Button>
  </div>;
}

export function CommercialPilotagePage() {
  const { profile, loading } = useAuth();
  if (loading) return <div className="grid min-h-48 place-items-center p-4 text-muted-foreground" aria-label="Vérification des droits"><Loader2 className="size-6 animate-spin" /></div>;
  if (!profile || !canViewCommercialControl(profile.role)) return <div role="alert" className="gutter-x py-8">
    <div className={cn(panel, 'p-7 text-center')}>
      <ShieldCheck className="mx-auto size-7 text-muted-foreground" aria-hidden />
      <h1 className="mt-3 text-lg font-semibold">Espace réservé</h1>
      <p className="mt-1 text-sm text-muted-foreground">Le pilotage commercial est réservé à la direction et aux responsables.</p>
    </div>
  </div>;
  return <CommercialPilotageContent key={`${profile.workspace_id}:${profile.id}`} workspaceId={profile.workspace_id} profileId={profile.id} />;
}

export default CommercialPilotagePage;

function CommercialPilotageContent({ workspaceId, profileId }: { workspaceId: string; profileId: string }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const detailAnchor = useRef<HTMLElement | null>(null);
  const [period, setPeriod] = useState<PilotagePeriod>('today');
  const [filter, setFilter] = useState<ControlFilter>('issues');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [limit, setLimit] = useState(8);
  const statsKey = [...PILOTAGE_QUERY_KEY, workspaceId, profileId, 'stats', period] as const;
  const controlKey = [...CONTROL_QUERY_KEY, workspaceId, profileId] as const;
  const stats = useQuery({ queryKey: statsKey, queryFn: () => fetchPilotageStats(workspaceId, period), staleTime: 15_000, refetchInterval: period === 'today' ? 30_000 : 60_000, retry: 1 });
  const control = useQuery({ queryKey: controlKey, queryFn: () => fetchCommercialControl(workspaceId), staleTime: 15_000, refetchInterval: 60_000, retry: 1 });
  const report = useMemo(() => control.data && !control.isError ? buildCommercialControl(control.data.leads, control.data.tasks, control.data.appointments, control.data.owners, new Date(control.dataUpdatedAt)) : null, [control.data, control.dataUpdatedAt, control.isError]);
  const visible = useMemo(() => report?.rows.filter(row => matchesControlFilter(row, filter)) ?? [], [report, filter]);
  const selected = visible.find(row => row.lead.id === selectedId) ?? visible[0] ?? null;
  const leadId = selected?.lead.id;
  const detailKey = [...PILOTAGE_QUERY_KEY, workspaceId, profileId, 'detail', leadId] as const;
  const detail = useQuery({
    queryKey: detailKey, queryFn: () => fetchPilotageDetail(workspaceId, leadId!), enabled: !!leadId,
    staleTime: 15_000, retry: 1, refetchInterval: 60_000,
  });
  const contactsInFlight = useRef(new Set<string>());
  const [activeContact, setActiveContact] = useState<string | null>(null);
  const [callDialog, setCallDialog] = useState<{ leadId: string; name: string } | null>(null);
  const callTrace = useRef<{ leadId: string; promise: Promise<string | null> } | null>(null);
  const recordingResult = useRef(false);
  const measured = stats.isError ? undefined : stats.data;
  const ratio = measured && measured.launched > 0 ? measured.results / measured.launched * 100 : undefined;
  const loadingStats = stats.isPending;
  const controlError = control.isError;
  const queueBusy = control.isPending;

  const chooseRow = (id: string) => {
    setSelectedId(id);
    if (window.matchMedia('(max-width: 1023px)').matches) {
      window.requestAnimationFrame(() => detailAnchor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };
  const selectFilter = (value: ControlFilter) => { setFilter(value); setLimit(8); };
  const refresh = () => {
    void stats.refetch();
    void control.refetch();
    if (leadId) void detail.refetch();
  };

  function invalidateContact(id: string) {
    void queryClient.invalidateQueries({ queryKey: PILOTAGE_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: CONTROL_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ['relances'] });
    void queryClient.invalidateQueries({ queryKey: ['relances-compteurs'] });
    void queryClient.invalidateQueries({ queryKey: ['lead-communications', id] });
    void queryClient.invalidateQueries({ queryKey: ['communications'] });
    void queryClient.invalidateQueries({ queryKey: ['leads'] });
  }
  function contact(event: MouseEvent<HTMLAnchorElement>, id: string, type: 'call_outbound' | 'sms_outbound') {
    const key = `${id}:${type}`;
    if (contactsInFlight.current.has(key) || (type === 'call_outbound' && callDialog)) { event.preventDefault(); return; }
    contactsInFlight.current.add(key);
    setActiveContact(key);
    // Le lien natif conserve l'action utilisateur (notamment sur iPhone).
    // Une communication journalisée n'est qu'un lancement d'appel ou un SMS déclaré.
    const promise = journaliserPreparationContact({ leadId: id, type, contenu: type === 'call_outbound' ? 'Appel depuis le pilotage commercial' : 'SMS depuis le pilotage commercial' })
      .then((communicationId) => { invalidateContact(id); return communicationId; })
      .catch((error: unknown) => { toast.error(error instanceof Error ? error.message : 'La communication n’a pas pu être journalisée.'); return null; })
      .finally(() => {
        contactsInFlight.current.delete(key);
        setActiveContact(current => current === key ? null : current);
      });
    if (type === 'call_outbound') {
      callTrace.current = { leadId: id, promise };
      setCallDialog({ leadId: id, name: selected?.lead.id === id ? leadName(selected.lead) : 'Fiche sélectionnée' });
    }
  }

  const closeCallDialog = () => {
    callTrace.current = null;
    setCallDialog(null);
  };
  const qualification = useMutation({
    mutationFn: async ({ target, trace, choix }: { target: { leadId: string; name: string }; trace: { leadId: string; promise: Promise<string | null> } | null; choix: ChoixResultat }) => {
      const resultat = resultatParCle(choix.cle);
      const appelId = trace?.leadId === target.leadId ? await trace.promise : null;
      const { traceErreur } = await enregistrerResultatAppel({ leadId: target.leadId, statut: resultat.statut,
        prochaineAction: choix.prochaineAction, note: choix.note, appelId, resultatLabel: resultat.label });
      return { label: resultat.label, linked: !!appelId && !traceErreur, traceErreur };
    },
    onSuccess: (result, variables) => {
      closeCallDialog();
      invalidateContact(variables.target.leadId);
      toast.success(`${variables.target.name} — ${result.label}`);
      if (!result.linked) toast.warning('Résultat enregistré, mais liaison au lancement non disponible.');
    },
    onError: (error: Error, variables) => {
      toast.error(error.message);
      if (error.message.startsWith('Statut enregistré')) {
        // La mise à jour métier a déjà réussi : éviter un second incrément NRP.
        closeCallDialog();
        invalidateContact(variables.target.leadId);
      }
    },
    onSettled: () => { recordingResult.current = false; },
  });
  const registerResult = (choix: ChoixResultat) => {
    if (!callDialog || recordingResult.current) return;
    recordingResult.current = true;
    qualification.mutate({ target: callDialog, trace: callTrace.current, choix });
  };
  const routeState = { background: fondDepuis(location) };
  return <div className="defilement-contenu min-h-0 min-w-0 flex-1 overflow-y-auto gutter-x space-y-4 pb-8 pt-2 sm:space-y-5 sm:pt-4" role="region" aria-label="Pilotage commercial" tabIndex={0}>
    <header className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><span className="size-1.5 rounded-full bg-done" aria-hidden /> Vue commerciale · {todayFormat.format(new Date())}</p>
        <h1 className="mt-1 text-[27px] font-bold leading-tight tracking-tight sm:text-[31px]">Pilotage commercial</h1>
        <p className="mt-1 text-sm text-muted-foreground">Une seule vue pour traiter, relancer et suivre l’activité.</p>
      </div>
      <div className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 lg:w-auto">
        <Select value={period} onValueChange={(value) => setPeriod(value as PilotagePeriod)}>
          <SelectTrigger className="min-h-10 min-w-0 gap-1 rounded-xl bg-card text-xs sm:text-sm" aria-label="Période des indicateurs"><CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden /><SelectValue placeholder={periods[period]} /></SelectTrigger>
          <SelectContent>{(Object.keys(periods) as PilotagePeriod[]).map(key => <SelectItem key={key} value={key}>{periods[key]}</SelectItem>)}</SelectContent>
        </Select>
        <Button asChild className="min-h-10 min-w-0 rounded-xl px-2 text-xs sm:px-4 sm:text-sm"><Link to="/leads"><UserRound className="size-4 shrink-0" aria-hidden /> Tous les leads</Link></Button>
        <Button type="button" size="icon" variant="outline" className="min-h-10 rounded-xl bg-card" aria-label="Actualiser le pilotage" onClick={refresh} disabled={stats.isFetching || control.isFetching}><RefreshCw className={cn('size-4', (stats.isFetching || control.isFetching) && 'animate-spin')} aria-hidden /></Button>
      </div>
    </header>

    <section aria-label="Indicateurs commerciaux" className="grid min-w-0 grid-cols-2 gap-2.5 xl:grid-cols-4 xl:gap-3.5">
      <KpiCard label="Appels lancés" icon={<Phone className="size-4" aria-hidden />} tone="blue" value={measured?.launched}
        loading={loadingStats} error={stats.isError}
        note="Clics sur « Appeler » dans le CRM" />
      <KpiCard label="Résultats renseignés" icon={<CheckCircle2 className="size-4" aria-hidden />} tone="green" value={measured?.results} secondary={measured?.launched}
        loading={loadingStats} error={stats.isError} ratio={ratio}
        note={ratio === undefined ? 'Résultats reliés aux appels lancés depuis Relances ou le pilotage' : <><strong className="font-semibold text-done">{Math.round(ratio)} %</strong> des lancements avec résultat relié</>} />
      <KpiCard label="SMS envoyés" icon={<MessageSquare className="size-4" aria-hidden />} tone="amber" value={measured?.sms}
        loading={loadingStats} error={stats.isError}
        note="Déclarés au clic · livraison non vérifiée" />
      <KpiCard label="Fiches à traiter" icon={<ClipboardList className="size-4" aria-hidden />} tone="red" value={report?.counts.issues}
        loading={queueBusy} error={controlError}
        note={report ? <><strong className="font-semibold text-urgent">{numbers.format(report.counts.overdue)} en retard</strong> · {numbers.format(report.counts.today)} aujourd’hui</> : 'File actuelle, hors période des appels'} />
    </section>
    {stats.isError && <QueryError title="Indicateurs d’activité indisponibles" retry={() => void stats.refetch()} />}

    <section className={cn(panel, 'p-3.5 sm:p-4')} aria-label="Appels Onoff">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          <Phone className="size-4 text-primary" aria-hidden /> Appels Onoff
          <span className="text-xs font-normal text-muted-foreground">{periods[period]} · Toute l’équipe</span>
        </h2>
        <Button asChild variant="link" size="sm" className="h-auto gap-1 px-0 py-1 text-xs font-semibold">
          <Link to="/communications?filtre=onoff">Voir le journal <ArrowRight className="size-3.5" aria-hidden /></Link>
        </Button>
      </header>
      {loadingStats ? <Skeleton className="mt-3 h-12" /> : measured?.inbound && measured.outbound ? (
        <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 sm:grid-cols-3">
          <div className="min-w-0 border-r border-border pr-3">
            <dt className="text-xs text-muted-foreground">Sortants</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums">{numbers.format(measured.outbound.placed)}</dd>
            <dd className="text-xs text-done">{numbers.format(measured.outbound.answered)} décroché{measured.outbound.answered > 1 ? 's' : ''}</dd>
          </div>
          <div className="min-w-0 sm:border-r sm:border-border sm:pr-3">
            <dt className="text-xs text-muted-foreground">Entrants</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums">{numbers.format(measured.inbound.received)}</dd>
            <dd className="flex flex-wrap gap-x-2 gap-y-1 text-xs">
              <span className="text-done">{numbers.format(measured.inbound.answered)} décroché{measured.inbound.answered > 1 ? 's' : ''}{measured.inbound.received > 0 && ` (${Math.round(measured.inbound.answered / measured.inbound.received * 100)} %)`}</span>
              <span className={measured.inbound.missed ? 'text-urgent' : 'text-muted-foreground'}>{numbers.format(measured.inbound.missed)} manqué{measured.inbound.missed > 1 ? 's' : ''}</span>
            </dd>
          </div>
          <div className="col-span-2 min-w-0 border-t border-border pt-3 sm:col-span-1 sm:border-0 sm:pt-0">
            <dt className="text-xs text-muted-foreground">Durée de communication</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums">{talkDuration(measured.talkSeconds)}</dd>
            <dd className="text-xs text-muted-foreground">{measured.talkSeconds == null ? 'Durées incomplètes' : 'Appels décrochés dans les deux sens'}</dd>
          </div>
        </dl>
      ) : <p className="mt-3 text-xs text-muted-foreground">
        {stats.isError ? 'Journal Onoff indisponible.' : 'Aucun appel Onoff importé sur cette période.'}
      </p>}
    </section>

    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:gap-5">
      <section className={panel} aria-labelledby="pilotage-queue-title">
        <header className="flex min-w-0 flex-wrap items-start justify-between gap-2 p-3.5 sm:p-4">
          <div className="min-w-0"><h2 id="pilotage-queue-title" className="text-base font-bold tracking-tight sm:text-lg">À traiter en priorité</h2><p className="mt-0.5 text-xs text-muted-foreground">Prochaine échéance, statut et responsable de la fiche.</p></div>
          <Button asChild variant="link" size="sm" className="h-auto shrink-0 gap-1 px-0 py-1 text-xs font-semibold"><Link to="/relances">Voir la file <ArrowRight className="size-3.5" aria-hidden /></Link></Button>
        </header>
        {queueBusy ? <div className="space-y-2 px-4 pb-4" aria-label="Chargement des fiches"><Skeleton className="h-9 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div> : controlError || !report ? <div className="px-4 pb-4"><QueryError title="File commerciale indisponible" retry={() => void control.refetch()} /></div> : <>
          <div className="flex min-w-0 flex-wrap gap-1.5 px-3.5 pb-3.5 sm:px-4" aria-label="Filtres de priorités">
            {filterLabels.map(({ key, label }) => <button key={key} type="button" aria-pressed={key === filter} onClick={() => selectFilter(key)}
              className={cn('flex min-h-8 max-w-full items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold leading-tight transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:text-xs',
                key === filter ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border bg-card text-muted-foreground hover:bg-muted/70')}>
              {label} <span className="tabular-nums">{numbers.format(report.counts[key])}</span>
            </button>)}
          </div>
          <div className="hidden min-w-0 grid-cols-[minmax(0,1.05fr)_minmax(0,0.9fr)_minmax(0,1fr)] gap-3 border-y border-border bg-muted/45 px-4 py-2.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground xl:grid">
            <span>Client / véhicule</span><span>Motif de suivi</span><span>Prochaine action</span>
          </div>
          {visible.length ? <ul className="divide-y divide-border border-t border-border xl:border-t-0">
            {visible.slice(0, limit).map(row => {
              const active = selected?.lead.id === row.lead.id;
              return <li key={row.lead.id} className="min-w-0">
                <button type="button" onClick={() => chooseRow(row.lead.id)}
                  aria-pressed={active} aria-label={`Afficher la fiche ${leadName(row.lead)}`}
                  className={cn('grid w-full min-w-0 grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] gap-x-3 gap-y-1 px-3.5 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.9fr)_minmax(0,1fr)] xl:items-center',
                    active ? 'bg-primary/[0.065] shadow-[inset_3px_0_0_hsl(var(--primary))]' : 'bg-card hover:bg-muted/45')}>
                  <div className="row-span-2 flex min-w-0 items-center gap-2.5 xl:row-auto">
                    <div className={cn('grid size-8 shrink-0 place-items-center rounded-lg text-xs font-bold', active ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground')}>{initials(row.lead)}</div>
                    <div className="min-w-0">
                      <p className="break-words text-xs font-semibold leading-snug sm:text-sm">{leadName(row.lead)}</p>
                      <p className="mt-1 break-words text-[11px] leading-snug text-muted-foreground">{vehicleText(row.lead)}{row.lead.city ? ` · ${row.lead.city}` : ''}</p>
                    </div>
                  </div>
                  <div className="min-w-0 text-right xl:text-left">
                    <StatusPill row={row} />
                    <p className="mt-1 hidden break-words text-[11px] text-muted-foreground xl:block">{statusLabels[row.lead.status] ?? row.lead.status}</p>
                  </div>
                  <div className="min-w-0 text-right xl:text-left">
                    <p className={cn('break-words text-xs font-semibold leading-snug', row.deadline === 'overdue' && 'text-urgent')}>{nextAction(row)}</p>
                    <p className="mt-1 break-words text-[11px] leading-snug text-muted-foreground">{formattedDate(row.actionAt) ?? 'Aucune date'}{!row.ownerLabel && <><span className="hidden xl:inline"> · </span><span className="block xl:inline">Sans responsable</span></>}</p>
                  </div>
                </button>
              </li>;
            })}
          </ul> : <div className="border-t border-border px-4 py-9 text-center"><CheckCircle2 className="mx-auto size-7 text-done" aria-hidden /><p className="mt-2 text-sm font-semibold">Aucune fiche dans ce filtre</p><p className="mt-1 text-xs text-muted-foreground">Choisissez une autre catégorie pour consulter la file.</p></div>}
          <footer className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border px-3.5 py-3 sm:px-4">
            <p className="text-[11px] text-muted-foreground">{Math.min(limit, visible.length)} sur {visible.length} fiche{visible.length === 1 ? '' : 's'} dans ce filtre</p>
            {visible.length > limit ? <Button type="button" size="sm" variant="outline" className="rounded-lg" onClick={() => setLimit(n => n + 12)}>Afficher la suite ({visible.length - limit})</Button> : <Button asChild variant="link" size="sm" className="h-auto gap-1 px-0 py-1 text-xs font-semibold"><Link to="/relances">Ouvrir les relances <ArrowRight className="size-3.5" aria-hidden /></Link></Button>}
          </footer>
        </>}
      </section>

      <section ref={detailAnchor} className={cn(panel, 'scroll-mt-20 self-start')} aria-labelledby="pilotage-detail-title">
        <header className="flex min-w-0 flex-wrap items-start justify-between gap-2 px-3.5 pb-2.5 pt-4 sm:px-4">
          <div className="min-w-0"><h2 id="pilotage-detail-title" className="text-base font-bold tracking-tight sm:text-lg">Fiche express</h2><p className="mt-0.5 text-xs text-muted-foreground">L’essentiel sans quitter le tableau de bord.</p></div>
          {leadId && <Button asChild variant="link" size="sm" className="h-auto gap-1 px-0 py-1 text-xs font-semibold"><Link to={`/interventions/${leadId}`} state={routeState}>Ouvrir <ArrowRight className="size-3.5" aria-hidden /></Link></Button>}
        </header>
        {!selected ? <div className="px-4 py-6 text-center text-xs text-muted-foreground">{queueBusy ? 'Chargement de la file…' : 'Sélectionnez une fiche dans la file commerciale.'}</div>
          : detail.isPending ? <div className="space-y-3 px-4 pb-4" aria-label="Chargement de la fiche"><Skeleton className="h-12 w-full" /><Skeleton className="h-24 w-full" /><Skeleton className="h-20 w-full" /></div>
          : detail.isError || !detail.data || detail.data.lead.id !== selected.lead.id ? <div className="px-4 pb-4"><QueryError title="Fiche express indisponible" retry={() => void detail.refetch()} /></div>
          : <DetailCards row={selected} data={detail.data} routeState={routeState} busyKey={activeContact} onContact={contact} />}
      </section>
    </div>
    <DialogueResultatAppel ouvert={!!callDialog} onOuvertChange={open => { if (!open && !recordingResult.current) closeCallDialog(); }}
      nom={callDialog?.name ?? ''} contexte="appel" enCours={qualification.isPending} onValider={registerResult} />
    <details className="rounded-xl border border-border bg-card/60 px-3.5 py-3 text-xs text-muted-foreground">
      <summary className="flex cursor-pointer items-center gap-2 font-semibold text-foreground"><Info className="size-4 shrink-0 text-muted-foreground" aria-hidden /> Périmètre et fiabilité des indicateurs</summary>
      <div className="mt-2 space-y-1.5 leading-relaxed">
        <p>La période suit l’heure de Paris. Le CRM compte les clics d’appel, les envois de SMS déclarés et les résultats explicitement reliés à un lancement depuis Relances ou le pilotage.</p>
        <p>Le journal Onoff compte les appels importés sur les lignes de l’équipe, y compris ceux sans fiche client. Un appel lancé dans le CRM peut aussi apparaître chez Onoff. Les deux compteurs se lisent séparément.</p>
        <p>Les compteurs n’incluent que les nouvelles traces structurées, depuis l’activation du suivi. L’historique non vérifié n’est pas assimilé à zéro ni reclassé.</p>
        <p>La file commerciale est un instantané des fiches actives avant intervention, indépendant de la période. Une fiche est comptée une seule fois dans « À traiter » ; les catégories peuvent se chevaucher. Échéance = première date du lead ou d’une tâche commerciale ouverte. Les champs absents restent signalés.</p>
        {report && <p>Exclusions du contrôle : {report.duplicateCount} doublon(s) signalé(s) et {report.interventionCount} fiche(s) avec intervention déjà enregistrée. Dernière lecture : {formattedDate(new Date(control.dataUpdatedAt).toISOString())}.</p>}
      </div>
    </details>
  </div>;
}

type DetailData = Awaited<ReturnType<typeof fetchPilotageDetail>>;
function DetailCards({ row, data, routeState, busyKey, onContact }: {
  row: ControlRow; data: DetailData; routeState: { background: ReturnType<typeof fondDepuis> };
  busyKey: string | null; onContact: (event: MouseEvent<HTMLAnchorElement>, id: string, type: 'call_outbound'|'sms_outbound') => void;
}) {
  const { lead, history } = data;
  const phone = lead.phone?.replace(/[^+\d]/g, '') ?? '';
  const usablePhone = /^\+?\d{6,15}$/.test(phone);
  const name = leadName(lead);
  const note = {
    overdue: 'La date enregistrée est dépassée.',
    missing: 'Aucune date valide sur le lead ou ses tâches ouvertes.',
    today: 'Une échéance est enregistrée pour aujourd’hui.',
    upcoming: 'Une échéance future est enregistrée.',
  }[row.deadline];
  return <>
    <div className="flex min-w-0 flex-wrap items-center gap-2.5 border-b border-border px-3.5 pb-4 pt-2 sm:px-4">
      <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-sm font-bold text-primary">{initials(lead)}</div>
      <div className="min-w-0 flex-1">
        <p className="break-words font-bold leading-tight">{name}</p>
        <p className="mt-1 break-words text-xs text-muted-foreground">{vehicleText(lead)} · {glassText(lead.glass_type)}</p>
      </div>
      <StatusPill row={row} />
    </div>
    <div className="space-y-3.5 p-3.5 sm:p-4">
      <dl className="grid grid-cols-2 gap-2">
        {[
          ['Origine', sourceText(lead.source, lead.acquisition_source)],
          ['Ville', lead.city || 'Non renseignée'],
          ['Assurance', lead.insurance || 'Non renseignée'],
          ['Responsable', row.ownerLabel ?? (row.taskOwnerAssigned ? 'Tâche attribuée, fiche sans responsable' : 'Non renseigné')],
        ].map(([label, value]) => <div key={label} className="min-w-0 rounded-lg border border-border/70 bg-muted/45 p-2.5">
          <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
          <dd className="mt-1 break-words text-xs font-semibold leading-snug sm:text-sm">{value}</dd>
        </div>)}
      </dl>
      <div className={cn('flex items-start gap-2.5 rounded-xl border p-3', toneClasses[rowStatus(row).tone])}>
        <Clock3 className="mt-0.5 size-5 shrink-0" aria-hidden />
        <div className="min-w-0"><p className="break-words text-sm font-semibold">{nextAction(row)}</p>
          <p className="mt-0.5 break-words text-xs leading-relaxed">{formattedDate(row.actionAt) ?? note}</p>
          {row.actionAt && <p className="mt-0.5 text-[11px] leading-relaxed opacity-85">{note}</p>}
          <p className="mt-1 text-[11px] opacity-85">{row.pendingTasks ? `${row.pendingTasks} tâche(s) commerciale(s) ouverte(s)` : 'Aucune tâche commerciale ouverte'}</p>
        </div>
      </div>
      {usablePhone ? <div>
        <div className="grid grid-cols-2 gap-2">
          {([
            ['call_outbound', 'Appeler', 'tel', Phone],
            ['sms_outbound', 'SMS', 'sms', MessageSquare],
          ] as const).map(([type, label, protocol, Icon]) => {
            const busy = busyKey === `${lead.id}:${type}`;
            return <Button key={type} asChild variant={type === 'call_outbound' ? 'default' : 'outline'} className="min-h-11 min-w-0 gap-2 rounded-xl">
              <a href={`${protocol}:${phone}`} aria-disabled={busy} onClick={event => onContact(event, lead.id, type)} aria-label={`${label} ${name}`}>
                {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Icon className="size-4 shrink-0" aria-hidden />}{label}
              </a>
            </Button>;
          })}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">Ouverture de l’application du téléphone. Le résultat peut être renseigné dans le dialogue après l’appel.</p>
      </div> : <div className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">Numéro non renseigné ou invalide : ouvrez la fiche pour le vérifier.</div>}
      <div className="border-t border-border pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Historique récent</h3><Button asChild variant="link" size="sm" className="h-auto px-0 py-1 text-xs font-semibold"><Link to={`/interventions/${lead.id}?tab=historique`} state={routeState}>Tout voir</Link></Button></div>
        {history.length ? <ul className="mt-3 space-y-3">
          {history.slice(0, 6).map(event => <li key={event.id} className="grid min-w-0 grid-cols-[27px_minmax(0,1fr)] gap-x-2 gap-y-0.5 sm:grid-cols-[27px_minmax(0,1fr)_auto]">
            <div className="row-span-2 grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground sm:row-auto"><FileText className="size-3.5" aria-hidden /></div>
            <div className="min-w-0"><p className="break-words text-xs font-semibold leading-snug">{event.label}</p>{event.detail && <p className="mt-0.5 line-clamp-2 break-words text-[11px] leading-snug text-muted-foreground">{event.detail}</p>}</div>
            <time className="col-start-2 text-[10px] text-muted-foreground sm:col-start-auto sm:text-right" dateTime={event.created_at}>{formattedDate(event.created_at) ?? 'Date inconnue'}</time>
          </li>)}
        </ul> : <p className="mt-3 text-xs text-muted-foreground">Aucun échange ou action journalisé dans la fiche.</p>}
      </div>
    </div>
  </>;
}
