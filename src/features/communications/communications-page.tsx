import { useState, useMemo } from 'react';
import { useAuth } from '@/features/auth/auth-context';
import { ConversationInbox } from './conversation-inbox';
import { groupInbox } from './inbox-model';
import { fetchInboxEvents, PAGE_INBOX } from './inbox-service';
import { OnoffRecording } from './onoff-recording';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Phone, PhoneMissed, MessageSquare, StickyNote,
  ArrowUpRight, ArrowDownLeft, Plus, Clock, AlertCircle,
  Voicemail, Settings, Loader2,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import type {
  Communication, SmsTemplate, Lead, Contact,
  CommunicationType, CommunicationStatus,
} from '@/types';
import { createCommunication, createSmsTemplate, fetchSmsTemplates, journaliserPreparationContact } from '@/services/activity-service';
import { fetchContacts } from '@/services/contacts-service';
import { fetchLeads } from '@/services/leads-service';
import { fetchProfiles } from '@/services/profiles-service';
import { displayedDuration, isOnoffCall, onoffAgent, onoffStatus } from './onoff-detail';

// ============ LABELS ============

const commTypeLabels: Record<string, string> = {
  sms_outbound: 'SMS envoyé',
  sms_inbound: 'SMS reçu',
  call_outbound: 'Appel sortant',
  call_inbound: 'Appel entrant',
  call_missed: 'Appel manqué',
  voicemail: 'Messagerie vocale',
  note: 'Note',
};

const commStatusLabels: Record<string, string> = {
  pending: 'En attente',
  sent: 'Envoyé',
  delivered: 'Livré',
  failed: 'Échec',
  received: 'Reçu',
  answered: 'Répondu',
  missed: 'Manqué',
  cancelled: 'Annulé',
};

type FilterKey = 'all' | 'onoff' | 'sms' | 'calls' | 'notes' | 'missed' | 'inbound' | 'outbound';

const filterItems: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Toutes' },
  { key: 'onoff', label: 'Appels Onoff' },
  { key: 'sms', label: 'SMS' },
  { key: 'calls', label: 'Appels' },
  { key: 'notes', label: 'Notes' },
  { key: 'missed', label: 'Appels manqués' },
  { key: 'inbound', label: 'Entrants' },
  { key: 'outbound', label: 'Sortants' },
];

function matchesFilter(comm: Communication, filter: FilterKey): boolean {
  switch (filter) {
    case 'all':
      return !comm.type.startsWith('email');
    case 'onoff':
      return isOnoffCall(comm);
    case 'sms':
      return comm.type === 'sms_outbound' || comm.type === 'sms_inbound';
    case 'calls':
      return comm.type.startsWith('call') || comm.type === 'voicemail';
    case 'notes':
      return comm.type === 'note';
    case 'missed':
      return comm.type === 'call_missed';
    case 'inbound':
      return !comm.type.startsWith('email') && comm.type !== 'note' && comm.direction === 'inbound';
    case 'outbound':
      return !comm.type.startsWith('email') && comm.type !== 'note' && comm.direction === 'outbound';
    default:
      return true;
  }
}

// ============ ICON / BADGE HELPERS ============

function typeIcon(type: CommunicationType): { Icon: typeof Phone; className: string } {
  switch (type) {
    case 'sms_outbound':
    case 'sms_inbound':
      return { Icon: MessageSquare, className: 'bg-upcoming-soft text-upcoming' };
    case 'call_outbound':
    case 'call_inbound':
      return { Icon: Phone, className: 'bg-done-soft text-done' };
    case 'call_missed':
      return { Icon: PhoneMissed, className: 'bg-urgent-soft text-urgent' };
    case 'voicemail':
      return { Icon: Voicemail, className: 'bg-due-soft text-due' };
    case 'note':
      return { Icon: StickyNote, className: 'bg-due-soft text-due' };
    default:
      return { Icon: MessageSquare, className: 'bg-muted text-muted-foreground' };
  }
}

function statusBadgeClass(status: CommunicationStatus): string {
  const green = ['delivered', 'answered', 'received'];
  const red = ['failed', 'missed'];
  const amber = ['pending'];
  if (green.includes(status)) return 'bg-done-soft text-done border-done/25';
  if (red.includes(status)) return 'bg-urgent-soft text-urgent border-urgent/25';
  if (amber.includes(status)) return 'bg-due-soft text-due border-due/25';
  return 'bg-muted/50 text-foreground border-border';
}

function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return '—';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s.toString().padStart(2, '0')}s`;
}

function formatRelative(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "À l'instant";
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `Il y a ${diffH} h`;
  const diffD = Math.floor(diffH / 24);
  if (diffD < 7) return `Il y a ${diffD} j`;
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatFull(iso: string): string {
  return new Date(iso).toLocaleString('fr-FR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

// ============ MAIN PAGE ============

export function CommunicationsPage() {
  const [params, setParams] = useSearchParams();
  const { profile, actorProfile } = useAuth();
  const workspaceId = profile?.workspace_id ?? '';
  const identity = `${workspaceId}:${profile?.id ?? ""}:${actorProfile?.id ?? ""}`;
  const [view, setView] = useState<'inbox'|'journal'>('inbox');
  const [limit, setLimit] = useState(PAGE_INBOX);
  const filter = filterItems.find(item => item.key === params.get('filtre'))?.key ?? 'all';
  const onoffOnly = filter === 'onoff';
  const setFilter = (key: FilterKey) => {
    const next = new URLSearchParams(params);
    if (key === 'all') next.delete('filtre');
    else next.set('filtre', key);
    setParams(next, { replace: true });
  };
  const [callOpen, setCallOpen] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);

  const { data: communications, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['communications', identity, onoffOnly ? 'onoff' : 'all', limit],
    queryFn: () => fetchInboxEvents(workspaceId, limit, onoffOnly),
    enabled: !!workspaceId,
    refetchInterval: onoffOnly ? 15_000 : 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

  const { data: profiles } = useQuery({
    queryKey: ['profiles', identity], queryFn: fetchProfiles,
    enabled: !!communications?.some(isOnoffCall),
  });
  const { data: leads } = useQuery({ queryKey: ['leads-all', identity], queryFn: () => fetchLeads({}), enabled: !!workspaceId });
  const { data: contacts } = useQuery({ queryKey: ['contacts-all', identity], queryFn: () => fetchContacts({}), enabled: !!workspaceId });
  const { data: templates } = useQuery({ queryKey: ['sms-templates', identity], queryFn: fetchSmsTemplates, enabled: !!workspaceId });

  const leadMap = useMemo(() => {
    const m = new Map<string, Lead>();
    (leads ?? []).filter(l=>l.workspace_id===workspaceId).forEach((l) => m.set(l.id, l));
    return m;
  }, [leads, workspaceId]);

  const contactMap = useMemo(() => {
    const m = new Map<string, Contact>();
    (contacts ?? []).filter(c=>c.workspace_id===workspaceId).forEach((c) => m.set(c.id, c));
    return m;
  }, [contacts, workspaceId]);

  const resolveName = (comm: Communication): string | null => {
    if (comm.contact_id) {
      const c = contactMap.get(comm.contact_id);
      if (c) return [c.first_name, c.last_name].filter(Boolean).join(' ') || c.phone || null;
    }
    if (comm.lead_id) {
      const l = leadMap.get(comm.lead_id);
      if (l && (!comm.contact_id || !l.contact_id || comm.contact_id===l.contact_id)) return [l.first_name, l.last_name].filter(Boolean).join(' ') || l.phone || null;
    }
    return null;
  };

  const filtered = useMemo(() => {
    return (communications ?? []).filter((c) => matchesFilter(c, filter));
  }, [communications, filter]);

  const counts = useMemo(() => {
    const all = communications ?? [];
    return {
      all: all.filter((c) => matchesFilter(c, 'all')).length,
      onoff: all.filter(isOnoffCall).length,
      sms: all.filter((c) => matchesFilter(c, 'sms')).length,
      calls: all.filter((c) => matchesFilter(c, 'calls')).length,
      notes: all.filter((c) => matchesFilter(c, 'notes')).length,
      missed: all.filter((c) => matchesFilter(c, 'missed')).length,
      inbound: all.filter((c) => matchesFilter(c, 'inbound')).length,
      outbound: all.filter((c) => matchesFilter(c, 'outbound')).length,
    } as Record<FilterKey, number>;
  }, [communications]);

  const threads = useMemo(() => groupInbox(filtered, contacts ?? [], leads ?? [], workspaceId), [filtered, contacts, leads, workspaceId]);

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <PageHeader
        title="Communications"
        description="Conversations par client, appels, SMS et journal interne"
        compactMobile
        compactWorkArea
        action={
          <>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild><Button type="button" size="sm" variant="outline" className="min-h-11 rounded-full md:hidden">Actions</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={()=>setCallOpen(true)}><Phone className="mr-2 size-4"/>Déclarer un appel</DropdownMenuItem>
              <DropdownMenuItem onSelect={()=>setSmsOpen(true)}><MessageSquare className="mr-2 size-4"/>Préparer un SMS</DropdownMenuItem>
              <DropdownMenuItem onSelect={()=>setNoteOpen(true)}><StickyNote className="mr-2 size-4"/>Ajouter une note</DropdownMenuItem>
              <DropdownMenuItem onSelect={()=>setTemplatesOpen(true)}><Settings className="mr-2 size-4"/>Modèles SMS</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="hidden items-center gap-2 md:flex">
            <Button
              variant="outline"
              size="sm"
              className="min-w-0 flex-1 rounded-full sm:flex-none"
              onClick={() => setTemplatesOpen(true)}
            >
              <Settings className="mr-2 h-4 w-4" />
              Modèles SMS
            </Button>
          </div>
          </>
        }
      />

      <div className="gutter-x flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-2 py-2">
        <div className="flex min-w-0 gap-1" aria-label="Affichage des communications">
          <Button type="button" className="min-h-11 rounded-full" size="sm" variant={view==='inbox'?'default':'outline'} aria-pressed={view==='inbox'} onClick={()=>setView('inbox')}>Conversations</Button>
          <Button type="button" className="min-h-11 rounded-full" size="sm" variant={view==='journal'?'default':'outline'} aria-pressed={view==='journal'} onClick={()=>setView('journal')}>Journal</Button>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><span>{communications?.length??0} chargés</span>{(communications?.length??0)>=limit&&<Button size="sm" variant="outline" disabled={isLoading} onClick={()=>setLimit(n=>n+PAGE_INBOX)}>Charger plus</Button>}</div>
      </div>
      {/* Action bar */}
      <div className="hidden shrink-0 gap-2 gutter-x border-b border-border py-3 md:flex md:flex-wrap md:items-center">
        <Button size="sm" className="w-full justify-center rounded-full sm:w-auto" onClick={() => setCallOpen(true)}>
          <Phone className="mr-2 h-4 w-4" />
          Déclarer un appel
        </Button>
        <Button size="sm" className="w-full justify-center rounded-full sm:w-auto" onClick={() => setSmsOpen(true)}>
          <MessageSquare className="mr-2 h-4 w-4" />
          Préparer un SMS
        </Button>
        <Button size="sm" className="w-full justify-center rounded-full sm:w-auto" onClick={() => setNoteOpen(true)}>
          <StickyNote className="mr-2 h-4 w-4" />
          Ajouter une note
        </Button>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Sidebar filters */}
        <aside className="w-full min-w-0 shrink-0 border-b border-border bg-card/50 lg:w-44 lg:border-b-0 lg:border-r lg:overflow-y-auto lg:scrollbar-thin">
          <nav className="flex gap-1 overflow-x-auto px-2 py-1 scrollbar-thin lg:flex-col lg:overflow-visible lg:p-3">
            <p className="hidden px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground lg:block">
              Filtrer
            </p>
            {filterItems.map((item) => {
              const active = filter === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => setFilter(item.key)}
                  aria-pressed={active}
                  className={
                    'flex min-h-10 shrink-0 items-center justify-between gap-3 rounded-full px-3 py-2 text-sm font-medium transition sm:rounded-lg ' +
                    (active
                      ? 'bg-secondary text-secondary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground')
                  }
                >
                  <span>{item.label}</span>
                  {onoffOnly === (item.key === 'onoff') && (
                    <span
                      className={
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold ' +
                        (active ? 'bg-white/15 text-secondary-foreground' : 'bg-muted text-muted-foreground')
                      }
                    >
                      {counts[item.key] ?? 0}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="mx-3 mb-3 hidden rounded-lg border bg-muted/40 p-3 lg:block">
            <p className="text-xs font-semibold">Journal des appels</p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
              Le filtre Appels Onoff charge les appels et messages vocaux importés avant les autres filtres. Les compteurs portent seulement sur les échanges chargés.
              Un appel lancé depuis le CRM reste une action distincte.
            </p>
          </div>
        </aside>

        {/* Boîte de réception : présentation isolée, sans modifier les liens. */}
        {!isLoading && !isError && filtered.length>0 && view==='inbox' ? <ConversationInbox
          key={`${identity}:${filter}`} threads={threads}
          renderEvent={comm=><CommunicationRow comm={comm} name={null} agent={onoffAgent(comm,profiles)} fullContent/>}
        /> : <div className="min-w-0 flex-1 overflow-y-auto scrollbar-thin">
          {isLoading && (
            <div className="p-3 sm:p-6">
              <div className="space-y-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-20 w-full rounded-lg" />
                ))}
              </div>
            </div>
          )}

          {isError && (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <AlertCircle className="mb-3 h-8 w-8 text-destructive" />
              <p className="text-sm text-muted-foreground">
                {(error as Error)?.message || 'Erreur de chargement'}
              </p>
              <Button variant="outline" className="mt-4 rounded-full" onClick={() => refetch()}>
                Réessayer
              </Button>
            </div>
          )}

          {!isLoading && !isError && filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-muted/50">
                <MessageSquare className="h-7 w-7 text-muted-foreground" strokeWidth={1.5} />
              </div>
              <h3 className="text-sm font-semibold text-foreground">
                {filter === 'all'
                  ? 'Aucune communication pour le moment'
                  : 'Aucune communication dans cette catégorie'}
              </h3>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                {filter === 'all'
                  ? "Passez votre premier appel, envoyez un SMS ou ajoutez une note pour démarrer l'historique."
                  : onoffOnly ? 'Aucun appel importé depuis Onoff. Vérifiez la connexion dans les paramètres d’intégration.'
                  : 'Changez de filtre ou créez une nouvelle communication avec les actions ci-dessus.'}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {onoffOnly ? (
                  <Button size="sm" variant="outline" onClick={() => refetch()}>Actualiser</Button>
                ) : (
                  <>
                    <Button size="sm" className="rounded-full" onClick={() => setCallOpen(true)}>
                      <Phone className="mr-2 h-4 w-4" />
                      Appeler
                    </Button>
                    <Button size="sm" className="rounded-full" onClick={() => setSmsOpen(true)}>
                      <MessageSquare className="mr-2 h-4 w-4" />
                      Préparer un SMS
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}

          {!isLoading && !isError && filtered.length > 0 && (
            <div className="space-y-2 p-3 sm:p-6">
              {filtered.map((comm) => (
                <CommunicationRow
                  key={comm.id}
                  comm={comm}
                  name={resolveName(comm)}
                  agent={onoffAgent(comm, profiles)}
                />
              ))}
            </div>
          )}
        </div>}
      </div>

      {/* Dialogs */}
      <CallDialog open={callOpen} onOpenChange={setCallOpen} leads={leads ?? []} contacts={contacts ?? []} />
      <SmsDialog
        open={smsOpen}
        onOpenChange={setSmsOpen}
        leads={leads ?? []}
        contacts={contacts ?? []}
        templates={templates ?? []}
      />
      <NoteDialog
        open={noteOpen}
        onOpenChange={setNoteOpen}
        leads={leads ?? []}
        contacts={contacts ?? []}
      />
      <SmsTemplatesDialog open={templatesOpen} onOpenChange={setTemplatesOpen} templates={templates ?? []} />
    </div>
  );
}

// ============ COMMUNICATION ROW ============

function CommunicationRow({ comm, name, agent, fullContent=false }: { comm: Communication; name: string | null; agent: string | null; fullContent?: boolean }) {
  const { Icon, className: iconClass } = typeIcon(comm.type);
  const onoff = isOnoffCall(comm);
  const duration = displayedDuration(comm);
  const isOutbound = comm.direction === 'outbound';
  const nonVerifie = comm.provider === 'demo' && comm.type !== 'note';
  const smsDeclare = comm.provider === 'manual_sms' && comm.type === 'sms_outbound';
  const appelLance = comm.provider === 'manual_call' && comm.type === 'call_outbound';
  const DirIcon = isOutbound ? ArrowUpRight : ArrowDownLeft;

  return (
    <div className={`min-w-0 rounded-xl border border-border ${fullContent&&comm.direction==='outbound'?'bg-primary/5':'bg-card'} p-3 transition hover:shadow-sm`}>
      <div className="flex min-w-0 flex-wrap items-start gap-2 sm:flex-nowrap sm:gap-3">
        {/* Type icon */}
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${iconClass}`}>
          <Icon className="h-4 w-4" strokeWidth={2} />
        </div>

        {/* Content */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-foreground">
              {nonVerifie && comm.type === 'sms_outbound' ? 'SMS enregistré' : commTypeLabels[comm.type] ?? comm.type}
            </span>
            <span
              className="inline-flex items-center gap-0.5 text-xs text-muted-foreground"
              title={isOutbound ? 'Sortant' : 'Entrant'}
            >
              <DirIcon className="h-3 w-3" />
            </span>
            {name && (
              <span className="truncate text-sm text-muted-foreground">· {name}</span>
            )}
          </div>

          {comm.subject && (
            <p className={onoff||fullContent ? 'mt-1 break-words text-sm font-medium' : 'mt-1 truncate text-sm font-medium text-foreground'}>{comm.subject}</p>
          )}
          {comm.content && (
            <p className={`mt-1 break-words text-sm text-muted-foreground ${fullContent?'whitespace-pre-wrap':'line-clamp-2'}`}>{comm.content}</p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span title={formatFull(comm.created_at)}>{onoff ? formatFull(comm.created_at) : formatRelative(comm.created_at)}</span>
            {agent && <span>{agent}</span>}
            {onoff && !comm.lead_id && !comm.contact_id && <span>Sans fiche associée</span>}
            {duration != null && duration > 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {formatDuration(duration)}
              </span>
            )}
            {comm.provider && comm.provider !== 'demo' && !smsDeclare && !appelLance && (
              <span className="uppercase">{comm.provider}</span>
            )}
          </div>
          {fullContent && <OnoffRecording communication={comm}/>}
        </div>

        {/* Status */}
        <div className="shrink-0">
          <Badge variant="outline" className={`rounded-full text-[10px] font-medium ${statusBadgeClass(nonVerifie ? 'pending' : comm.status)}`}>
            {appelLance ? 'Lancé' : smsDeclare ? 'Envoyé (déclaré)' : nonVerifie ? 'Non vérifié' : onoff ? onoffStatus(comm) : commStatusLabels[comm.status] ?? comm.status}
          </Badge>
        </div>
      </div>
    </div>
  );
}

// ============ SHARED SELECT HELPERS ============

function personLabel(p: { first_name: string | null; last_name: string | null; phone?: string | null; email?: string | null }): string {
  const name = [p.first_name, p.last_name].filter(Boolean).join(' ');
  if (name) return name;
  if (p.phone) return p.phone;
  if (p.email) return p.email;
  return 'Sans nom';
}

type ContactOption = { id: string; label: string; sub?: string | null };

function buildOptions(leads: Lead[], contacts: Contact[]): ContactOption[] {
  const opts: ContactOption[] = [];
  contacts.forEach((c) =>
    opts.push({
      id: `contact:${c.id}`,
      label: personLabel(c),
      sub: c.phone ?? c.email ?? null,
    }),
  );
  leads.forEach((l) =>
    opts.push({
      id: `lead:${l.id}`,
      label: personLabel(l),
      sub: l.phone ?? l.email ?? null,
    }),
  );
  return opts;
}

function parseOption(value: string): { kind: 'contact' | 'lead'; id: string } | null {
  if (!value) return null;
  const [kind, id] = value.split(':');
  if (kind !== 'contact' && kind !== 'lead') return null;
  return { kind, id };
}

// ============ CALL DIALOG ============

function CallDialog({
  open, onOpenChange, leads, contacts,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  leads: Lead[];
  contacts: Contact[];
}) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState('');
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState<'' | 'answered' | 'no_answer' | 'voicemail'>('');
  const [duration, setDuration] = useState('0');
  const [notes, setNotes] = useState('');

  const options = useMemo(() => buildOptions(leads, contacts), [leads, contacts]);

  const reset = () => {
    setTarget('');
    setPhone('');
    setResult('');
    setDuration('0');
    setNotes('');
  };

  const mutation = useMutation({
    mutationFn: async () => {
      if (!result) throw new Error('Choisissez le résultat réel de l’appel.');
      const parsed = parseOption(target);
      const durationSeconds = Math.max(0, parseInt(duration, 10) || 0);

      let type: CommunicationType;
      let status: CommunicationStatus;
      if (result === 'answered') {
        type = 'call_outbound';
        status = 'answered';
      } else if (result === 'voicemail') {
        type = 'voicemail';
        status = 'delivered';
      } else {
        type = 'call_missed';
        status = 'missed';
      }

      const base: Partial<Communication> = {
        type,
        direction: 'outbound',
        status,
        content: notes || null,
        duration_seconds: result === 'answered' ? durationSeconds : null,
      };
      if (parsed?.kind === 'contact') base.contact_id = parsed.id;
      if (parsed?.kind === 'lead') base.lead_id = parsed.id;

      const res = await createCommunication(base);
      if (res.error) throw new Error(res.error);
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['communications'] });
      toast.success('Résultat déclaré. Non vérifié par la téléphonie.');
      reset();
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as Error)?.message || "Erreur lors de l'enregistrement de l'appel"),
  });

  const handleSubmit = () => {
    if (!target && !phone.trim()) {
      toast.error('Sélectionnez un contact ou saisissez un numéro');
      return;
    }
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }}>
      <DialogContent className="max-w-lg sm:rounded-xl">
        <DialogHeader>
          <DialogTitle>Enregistrer un appel</DialogTitle>
          <DialogDescription>
            Déclarez le résultat d’un appel déjà passé. Le CRM ne le vérifie pas auprès de l’opérateur.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-sm">Contact / numéro</Label>
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger className="rounded-lg">
                <SelectValue placeholder="Sélectionner un contact ou un lead" />
              </SelectTrigger>
              <SelectContent>
                {options.length === 0 && (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    Aucun contact ni lead disponible
                  </div>
                )}
                {options.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.label}{o.sub ? ` · ${o.sub}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm">Numéro appelé (si non lié)</Label>
            <Input
              placeholder="Ex : 06 12 34 56 78"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="rounded-lg"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-sm">Résultat de l'appel</Label>
              <Select value={result} onValueChange={(v) => setResult(v as typeof result)}>
                <SelectTrigger className="rounded-lg">
                  <SelectValue placeholder="Choisir le résultat" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="answered">Répondu</SelectItem>
                  <SelectItem value="no_answer">Pas de réponse</SelectItem>
                  <SelectItem value="voicemail">Messagerie vocale</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm">Durée (secondes)</Label>
              <Input
                type="number"
                min={0}
                placeholder="0"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                className="rounded-lg"
                disabled={result !== 'answered'}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm">Notes</Label>
            <Textarea
              placeholder="Compte-rendu de l'appel..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="rounded-lg resize-none"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" className="rounded-full" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button className="rounded-full" disabled={mutation.isPending || !result} onClick={handleSubmit}>
            {mutation.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Phone className="mr-2 h-4 w-4" />
            )}
            Enregistrer l'appel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============ SMS DIALOG ============

function SmsDialog({
  open, onOpenChange, leads, contacts, templates,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  leads: Lead[];
  contacts: Contact[];
  templates: SmsTemplate[];
}) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState('');
  const [phone, setPhone] = useState('');
  const [templateId, setTemplateId] = useState('none');
  const [message, setMessage] = useState('');

  const options = useMemo(() => buildOptions(leads, contacts), [leads, contacts]);

  const reset = () => {
    setTarget('');
    setPhone('');
    setTemplateId('none');
    setMessage('');
  };

  const handleTemplateChange = (value: string) => {
    setTemplateId(value);
    if (value === 'none') {
      setMessage('');
      return;
    }
    const t = templates.find((tpl) => tpl.id === value);
    if (t) setMessage(t.content);
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const parsed = parseOption(target);
      const person = parsed?.kind === 'lead'
        ? leads.find(l => l.id === parsed.id)
        : parsed?.kind === 'contact' ? contacts.find(c => c.id === parsed.id) : null;
      const number = (parsed ? person?.phone : phone)?.replace(/[^+0-9]/g, '');
      if (!number || !/^\+?\d{6,15}$/.test(number)) {
        throw new Error('Aucun numéro valide pour ce destinataire.');
      }
      await journaliserPreparationContact({
        leadId: parsed?.kind === 'lead' ? parsed.id : null,
        contactId: parsed?.kind === 'contact' ? parsed.id : null,
        type: 'sms_outbound',
        contenu: message,
        telephone: number,
      });
      return { number, body: message };
    },
    onSuccess: ({ number, body }) => {
      queryClient.invalidateQueries({ queryKey: ['communications'] });
      queryClient.invalidateQueries({ queryKey: ['lead-communications'] });
      queryClient.invalidateQueries({ queryKey: ['client-suivi'] });
      queryClient.invalidateQueries({ queryKey: ['relances'] });
      queryClient.invalidateQueries({ queryKey: ['relances-compteurs'] });
      toast.success('SMS déclaré envoyé. Confirmez l’envoi dans votre messagerie.');
      reset();
      onOpenChange(false);
      window.location.href = `sms:${number}?body=${encodeURIComponent(body)}`;
    },
    onError: (err) => toast.error((err as Error)?.message || "Erreur de préparation du SMS"),
  });

  const handleSubmit = () => {
    if (!message.trim()) {
      toast.error('Le message est vide');
      return;
    }
    if (!target && !phone.trim()) {
      toast.error('Sélectionnez un contact ou saisissez un numéro');
      return;
    }
    mutation.mutate();
  };

  const remaining = 160 - message.length;

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }}>
      <DialogContent className="max-w-lg sm:rounded-xl">
        <DialogHeader>
          <DialogTitle>Préparer un SMS</DialogTitle>
          <DialogDescription>
            Le clic compte comme un SMS envoyé (déclaré). L’application SMS s’ouvre ; aucune livraison n’est vérifiée par un opérateur.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-sm">Destinataire</Label>
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger className="rounded-lg">
                <SelectValue placeholder="Sélectionner un contact ou un lead" />
              </SelectTrigger>
              <SelectContent>
                {options.length === 0 && (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    Aucun contact ni lead disponible
                  </div>
                )}
                {options.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.label}{o.sub ? ` · ${o.sub}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm">Numéro (si non lié)</Label>
            <Input
              placeholder="Ex : 06 12 34 56 78"
              value={phone}
              disabled={!!target}
              onChange={(e) => setPhone(e.target.value)}
              className="rounded-lg"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm">Modèle</Label>
            <Select value={templateId} onValueChange={handleTemplateChange}>
              <SelectTrigger className="rounded-lg">
                <SelectValue placeholder="Message personnalisé" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Aucun (message personnalisé)</SelectItem>
                {templates.map((t) => (
                  <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-sm">Message</Label>
              <span className={`text-[11px] ${remaining < 0 ? 'text-urgent' : 'text-muted-foreground'}`}>
                {message.length}/160
              </span>
            </div>
            <Textarea
              placeholder="Saisissez votre message..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              className="rounded-lg resize-none"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" className="rounded-full" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button className="rounded-full" disabled={mutation.isPending} onClick={handleSubmit}>
            {mutation.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <MessageSquare className="mr-2 h-4 w-4" />
            )}
            Ouvrir la messagerie
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============ NOTE DIALOG ============

function NoteDialog({
  open, onOpenChange, leads, contacts,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  leads: Lead[];
  contacts: Contact[];
}) {
  const queryClient = useQueryClient();
  const [entityType, setEntityType] = useState<'lead' | 'contact'>('contact');
  const [target, setTarget] = useState('');
  const [content, setContent] = useState('');

  const reset = () => {
    setEntityType('contact');
    setTarget('');
    setContent('');
  };

  const list = entityType === 'contact' ? contacts : leads;

  const mutation = useMutation({
    mutationFn: async () => {
      const base: Partial<Communication> = {
        type: 'note',
        direction: 'outbound',
        status: 'sent',
        content,
      };
      if (entityType === 'contact') base.contact_id = target;
      else base.lead_id = target;
      const res = await createCommunication(base);
      if (res.error) throw new Error(res.error);
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['communications'] });
      toast.success('Note ajoutée');
      reset();
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as Error)?.message || "Erreur lors de l'ajout de la note"),
  });

  const handleSubmit = () => {
    if (!target) {
      toast.error('Sélectionnez une entité');
      return;
    }
    if (!content.trim()) {
      toast.error('La note est vide');
      return;
    }
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }}>
      <DialogContent className="max-w-lg sm:rounded-xl">
        <DialogHeader>
          <DialogTitle>Ajouter une note</DialogTitle>
          <DialogDescription>
            Associez une note à un contact ou un lead.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-sm">Type</Label>
              <Select value={entityType} onValueChange={(v) => { setEntityType(v as 'lead' | 'contact'); setTarget(''); }}>
                <SelectTrigger className="rounded-lg">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="contact">Contact</SelectItem>
                  <SelectItem value="lead">Lead</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm">{entityType === 'contact' ? 'Contact' : 'Lead'}</Label>
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger className="rounded-lg">
                  <SelectValue placeholder={`Sélectionner un ${entityType}`} />
                </SelectTrigger>
                <SelectContent>
                  {list.length === 0 && (
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                      Aucun {entityType} disponible
                    </div>
                  )}
                  {list.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {personLabel(p)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm">Contenu</Label>
            <Textarea
              placeholder="Saisissez votre note..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={4}
              className="rounded-lg resize-none"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" className="rounded-full" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button className="rounded-full" disabled={mutation.isPending} onClick={handleSubmit}>
            {mutation.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <StickyNote className="mr-2 h-4 w-4" />
            )}
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============ SMS TEMPLATES DIALOG ============

function SmsTemplatesDialog({
  open, onOpenChange, templates,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  templates: SmsTemplate[];
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('general');
  const [content, setContent] = useState('');

  const reset = () => {
    setName('');
    setCategory('general');
    setContent('');
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await createSmsTemplate(name, content, category);
      if (res.error) throw new Error(res.error);
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sms-templates'] });
      toast.success('Modèle créé');
      reset();
    },
    onError: (err) => toast.error((err as Error)?.message || 'Erreur de création du modèle'),
  });

  const handleSubmit = () => {
    if (!name.trim()) {
      toast.error('Le nom est requis');
      return;
    }
    if (!content.trim()) {
      toast.error('Le contenu est requis');
      return;
    }
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl sm:rounded-xl">
        <DialogHeader>
          <DialogTitle>Modèles SMS</DialogTitle>
          <DialogDescription>
            Créez et consultez vos modèles de messages réutilisables.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Existing templates */}
          <div className="max-h-64 space-y-2 overflow-y-auto scrollbar-thin">
            {templates.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-8 text-center">
                <MessageSquare className="mb-2 h-6 w-6 text-muted-foreground" strokeWidth={1.5} />
                <p className="text-sm text-muted-foreground">Aucun modèle pour le moment</p>
              </div>
            ) : (
              templates.map((t) => (
                <div key={t.id} className="rounded-lg border border-border p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-foreground">{t.name}</span>
                    <Badge variant="outline" className="rounded-full text-[10px]">
                      {t.category}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-sm text-muted-foreground line-clamp-2">{t.content}</p>
                </div>
              ))
            )}
          </div>

          {/* Create new template */}
          <div className="rounded-lg border border-border p-4 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Nouveau modèle
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-sm">Nom</Label>
                <Input
                  placeholder="Ex : Confirmation RDV"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="rounded-lg"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">Catégorie</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger className="rounded-lg">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="general">Général</SelectItem>
                    <SelectItem value="appointment">Rendez-vous</SelectItem>
                    <SelectItem value="follow_up">Relance</SelectItem>
                    <SelectItem value="confirmation">Confirmation</SelectItem>
                    <SelectItem value="info">Information</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm">Contenu</Label>
              <Textarea
                placeholder="Contenu du modèle..."
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={3}
                className="rounded-lg resize-none"
              />
            </div>
            <div className="flex justify-end">
              <Button size="sm" className="rounded-full" disabled={mutation.isPending} onClick={handleSubmit}>
                {mutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="mr-2 h-4 w-4" />
                )}
                Créer le modèle
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" className="rounded-full" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
