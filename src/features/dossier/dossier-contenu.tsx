import { useAuth } from '@/features/auth/auth-context';
import { PhotosInterventionFiche } from '@/features/techniciens/photos-intervention';
import { useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Phone, MessageSquare, Mail, FileText, StickyNote, CalendarClock,
  User, Briefcase, UserCog, Send, History, Copy, Award, Gift, Printer, Receipt,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  formatDateTime, profileName, LIBELLE_VITRAGE, sourceLabels, commercialActionForStatus, statusLabels,
} from '@/features/leads/lead-shared';
import { fetchCommunications, fetchNotes, createNote } from '@/services/activity-service';
import { communicationDetail } from '@/features/communications/onoff-detail';
import { OnoffRecording } from '@/features/communications/onoff-recording';
import { fetchTasks } from '@/services/planning-service';
import { fetchInterventionsDuContact, analyserDoublon } from '@/services/leads-service';
import { fetchOnifyGlassCaseByLeadId } from '@/services/cases-service';
import type { Communication, Lead, Note, Profile, Task } from '@/types';
import type { AnalyseDoublon } from '@/services/leads-service';
import { ONGLETS, type OngletDossier } from './dossier-constants';
import { StatusBadge } from '@/features/leads/status-badge';
import { attenteDuLead } from '@/features/leads/anciennete';
import { DocumentsClientPanel } from './documents-client-panel';
import { DevisPilotPanel } from '@/features/billing/devis-pilot-panel';
import { FacturationClient } from '@/features/billing/facturation-client';
import { lireAttributionMeta } from '@/features/leads/meta-attribution';
import { BonRemiseCadeauDialog } from './gift-voucher-dialog';
import { RendezVousFichePanel } from './rendez-vous-fiche-panel';
import { LeadOverviewSummary } from './lead-overview-summary';
import { OnifyLeadEnrichment } from './onify-glass-handoff';
import { nextDossierAction } from './next-action';
import { LeadTasksPanel } from '@/features/tasks/lead-tasks-panel';

interface EvenementTimeline {
  cle: string;
  date: string;
  icone: typeof Phone;
  titre: string;
  detail: string | null;
  communication?: Communication;
}

const ICONE_COMM: Record<string, typeof Phone> = {
  call_outbound: Phone, call_inbound: Phone, call_missed: Phone,
  sms_outbound: MessageSquare, sms_inbound: MessageSquare,
  email_outbound: Mail, email_inbound: Mail,
  voicemail: Phone, note: StickyNote,
};

const LIBELLE_COMM: Record<string, string> = {
  call_outbound: 'Appel sortant', call_inbound: 'Appel entrant',
  call_missed: 'Appel manqué', sms_outbound: 'SMS envoyé',
  sms_inbound: 'SMS reçu', email_outbound: 'Email envoyé',
  email_inbound: 'Email reçu', voicemail: 'Messagerie', note: 'Note',
};

interface DossierContenuProps {
  lead: Lead;
  profiles: Profile[];
  onglet: OngletDossier;
  onUpdate: (updates: Partial<Lead>) => void;
  enregistrement: boolean;
  onVoirHistorique: () => void;
  peutGererRendezVous: boolean;
  onVoirRendezVous: () => void;
  onVoirDocuments: () => void;
}

export function DossierContenu({
  lead, profiles, onglet, onUpdate, enregistrement, onVoirHistorique,
  peutGererRendezVous, onVoirRendezVous, onVoirDocuments,
}: DossierContenuProps) {
  const queryClient = useQueryClient();
  const { actorProfile, impersonation } = useAuth();
  const [nouvelleNote, setNouvelleNote] = useState('');
  const [saisieNoteOuverte, setSaisieNoteOuverte] = useState(false);
  const defilementNotes = useRef<HTMLDivElement>(null);
  const [bonCadeauOuvert, setBonCadeauOuvert] = useState(false);

  const { data: onifyCase } = useQuery({
    queryKey: ['onify-glass-case', lead.id],
    queryFn: () => fetchOnifyGlassCaseByLeadId(lead.id),
    enabled: onglet === 'apercu',
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });

  const { data: communications, isLoading: chargeComms } = useQuery({
    queryKey: ['lead-communications', lead.id],
    queryFn: () => fetchCommunications({ leadId: lead.id }),
    enabled: onglet === 'apercu' || onglet === 'historique',
    refetchInterval: 20_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const { data: notes, isLoading: chargeNotes, isError: erreurNotes, refetch: relireNotes } = useQuery({
    queryKey: ['lead-notes', lead.id],
    queryFn: () => fetchNotes({ leadId: lead.id }),
  });
  const { data: taches, isLoading: chargeTaches, isError: erreurTaches } = useQuery({
    queryKey: ['lead-tasks', lead.id],
    queryFn: () => fetchTasks({ leadId: lead.id }),
  });

  // Un client peut revenir : pare-brise en janvier, lunette arriere en juillet.
  // Chaque intervention est un lead distinct rattache au meme contact.
  const { data: autresInterventions } = useQuery({
    queryKey: ['interventions-contact', lead.contact_id, lead.id],
    queryFn: () => fetchInterventionsDuContact(lead.contact_id as string, lead.id),
    enabled: !!lead.contact_id,
  });

  const { data: doublon } = useQuery({
    queryKey: ['doublon', lead.id, lead.phone, lead.email],
    queryFn: () => analyserDoublon({
      phone: lead.phone, email: lead.email, excludeLeadId: lead.id,
    }),
    enabled: !!(lead.phone || lead.email),
  });

  const ajouterNote = useMutation({
    mutationFn: async () => {
      const result = await createNote({ lead_id: lead.id, content: nouvelleNote.trim() });
      if (result.error || !result.note) throw new Error(result.error ?? 'La note n’a pas été enregistrée.');
      return result.note;
    },
    onSuccess: async () => {
      setNouvelleNote('');
      setSaisieNoteOuverte(false);
      await queryClient.invalidateQueries({ queryKey: ['lead-notes', lead.id] });
      defilementNotes.current?.scrollTo({ top: 0 });
      toast.success('Note ajoutée');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const timeline = useMemo<EvenementTimeline[]>(() => {
    const evenements: EvenementTimeline[] = [];

    for (const c of communications ?? []) {
      evenements.push({
        cle: `c-${c.id}`, date: c.created_at,
        icone: ICONE_COMM[c.type] ?? MessageSquare,
        titre: c.provider === 'manual_call' && c.type === 'call_outbound'
          ? 'Appel lancé (résultat non vérifié)'
          : c.provider === 'manual_sms' && c.type === 'sms_outbound'
          ? 'SMS envoyé (déclaré)'
          : c.provider === 'demo' && c.type !== 'note'
          ? (c.type === 'sms_outbound' ? 'SMS enregistré (non vérifié)' : (LIBELLE_COMM[c.type] ?? c.type) + ' (non vérifié)')
          : LIBELLE_COMM[c.type] ?? c.type,
        detail: communicationDetail(c, profiles),
        communication: c,
      });
    }
    for (const n of notes ?? []) {
      evenements.push({
        cle: `n-${n.id}`, date: n.created_at, icone: StickyNote,
        titre: 'Note', detail: n.content,
      });
    }
    for (const t of taches ?? []) {
      evenements.push({
        cle: `t-${t.id}`, date: t.created_at, icone: CalendarClock,
        titre: `Tâche : ${t.title}`,
        detail: t.status === 'done' ? 'Terminée' : 'En attente',
      });
    }

    return evenements.sort((a, b) => b.date.localeCompare(a.date));
  }, [communications, notes, taches, profiles]);

  if (onglet === 'historique') {
    return (
      <div className="mx-auto max-w-3xl">
        <Timeline evenements={timeline} chargement={chargeComms} complet />
      </div>
    );
  }

  if (onglet === 'documents') {
    return <>
      {actorProfile && !impersonation && ['admin', 'manager', 'advisor'].includes(actorProfile.role) && <div className="mx-auto mb-4 max-w-3xl"><PhotosInterventionFiche dossierId={lead.id} /></div>}
      <DocumentsClientPanel lead={lead} />
    </>;
  }

  // La facturation ne depend pas du dossier vitrage : elle vit sur le client,
  // synchronisee depuis Onify. Attendre la conversion revenait a n'afficher
  // jamais rien -- deux dossiers vitrage existent, pour 146 factures.
  if (onglet === 'facturation') {
    const quotePilot = actorProfile?.role === 'admin' && actorProfile.dans_zone_test && !impersonation;
    if (!lead.contact_id && !quotePilot) return <SansClient />;
    return <div className="space-y-4">
      {quotePilot && <DevisPilotPanel key={lead.id} lead={lead} />}
      {lead.contact_id && <FacturationClient contactId={lead.contact_id} plaque={lead.vehicle_registration} />}
    </div>;
  }

  if (onglet === 'rdv') {
    return peutGererRendezVous
      ? <div className="mx-auto max-w-3xl"><RendezVousFichePanel key={lead.id} leadId={lead.id} /></div>
      : <OngletAVenir onglet={onglet} />;
  }

  if (onglet === 'assurance') {
    return (
      <div className="mx-auto max-w-3xl">
        <OnifyLeadEnrichment lead={lead} />
      </div>
    );
  }

  if (onglet !== 'apercu') {
    return <OngletAVenir onglet={onglet} />;
  }

  const conseiller = profiles.find((p) => p.id === lead.assigned_user_id) ?? null;
  const attributionMeta = lead.source === 'meta' ? lireAttributionMeta(lead) : null;
  const lignesDossier: [string, string | null][] = attributionMeta
    ? [
        ['Source', 'Meta Lead Ads'],
        ['Campagne Meta', attributionMeta.campagne],
        ['Ensemble de publicités', attributionMeta.ensemble],
        ['Publicité', attributionMeta.publicite],
        ['Formulaire', attributionMeta.formulaire],
        ['Lead Meta', attributionMeta.lead],
        ['Reçu le', formatDateTime(lead.received_at || lead.created_at)],
        ['En attente depuis', attenteDuLead(lead).libelle],
      ]
    : [
        ['Source', sourceLabels[lead.source] ?? lead.source],
        ['Campagne', lead.campaign_name],
        ['Reçu le', formatDateTime(lead.received_at || lead.created_at)],
        ['En attente depuis', attenteDuLead(lead).libelle],
      ];

  return (
    <>
      <div className="space-y-4">
        {doublon && doublon.type !== 'aucun' && <BandeauDoublon analyse={doublon} />}
        <ProchaineAction lead={lead} tasks={taches ?? []} loading={chargeTaches} error={erreurTaches} onVoirDocuments={onVoirDocuments} />
        <section aria-label="Notes du dossier" className="min-w-0 rounded-xl border border-primary/25 bg-card p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <StickyNote aria-hidden className="h-4 w-4 text-primary" />
                Notes du dossier
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">Les plus récentes en premier</p>
            </div>
            <Button type="button" size="sm" className="rounded-full"
              aria-expanded={saisieNoteOuverte}
              onClick={() => setSaisieNoteOuverte(!saisieNoteOuverte)}
              disabled={ajouterNote.isPending}>
              {saisieNoteOuverte ? 'Masquer la saisie' : 'Ajouter une note'}
            </Button>
          </div>
          {saisieNoteOuverte && (
            <form className="mt-3 max-w-3xl space-y-2" onSubmit={(event) => {
              event.preventDefault();
              if (nouvelleNote.trim() && !ajouterNote.isPending) ajouterNote.mutate();
            }}>
              <Textarea
                aria-label="Nouvelle note"
                autoFocus
                value={nouvelleNote}
                onChange={(e) => setNouvelleNote(e.target.value)}
                placeholder="Ce qui s’est dit pendant l’appel…"
                className="min-h-[80px] rounded-lg"
                disabled={ajouterNote.isPending}
              />
              <div className="flex justify-end">
                <Button type="submit" size="sm" className="rounded-full"
                  disabled={!nouvelleNote.trim() || ajouterNote.isPending}>
                  <Send aria-hidden className="mr-1.5 h-3.5 w-3.5" />
                  Enregistrer la note
                </Button>
              </div>
            </form>
          )}
          {chargeNotes ? <Skeleton className="mt-3 h-12 w-full" />
            : erreurNotes ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role="status">
                Notes indisponibles.
                <Button type="button" size="sm" variant="ghost" onClick={() => void relireNotes()}>Réessayer</Button>
              </div>
            ) : notes && notes.length > 0 ? (
              <>
                <div ref={defilementNotes} role="region" aria-label="Liste des notes du dossier"
                  tabIndex={0}
                  className="mt-3 max-h-56 overflow-y-auto rounded-lg pr-1 scrollbar-thin [overflow-anchor:none] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:max-h-64">
                  <ul className="divide-y divide-border">
                    {notes.map((note, index) => (
                      <NoteLisible key={note.id} note={note} profiles={profiles} recente={index === 0} />
                    ))}
                  </ul>
                </div>
                {notes.length > 3 && (
                  <p className="mt-2 text-xs text-muted-foreground">Défiler dans la liste pour lire les notes précédentes.</p>
                )}
              </>
            ) : <p className="mt-2 text-sm text-muted-foreground">Aucune note sur ce dossier.</p>}
        </section>
        <LeadOverviewSummary
          lead={lead}
          onifyCase={onifyCase}
          onUpdate={onUpdate}
          disabled={enregistrement}
          rendezVous={peutGererRendezVous
            ? <RendezVousFichePanel key={lead.id} leadId={lead.id} onVoirRendezVous={onVoirRendezVous} />
            : undefined}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(17rem,2fr)]">
      <div id="dossier-taches" className="min-w-0 space-y-6">
        <LeadTasksPanel
          lead={lead}
          profiles={profiles}
          tasks={taches ?? []}
        />

      </div>

      {/* Colonne laterale : historique et metadonnees stables, consultables
          sans interrompre la saisie de la colonne principale. */}
      <div className="space-y-4">
        <OnifyLeadEnrichment lead={lead} />

        <Bloc titre="Derniers échanges">
          <Timeline evenements={timeline.slice(0, 5)} chargement={chargeComms} />
          {timeline.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-3 w-full rounded-full"
              onClick={onVoirHistorique}
            >
              Voir tout l’historique
            </Button>
          )}
        </Bloc>

        {autresInterventions && autresInterventions.length > 0 && (
          <section className="rounded-xl border border-border bg-card p-4">
            <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <History className="h-3.5 w-3.5" />
              Déjà client
              <span className="ml-auto tabular normal-case">
                {autresInterventions.length + 1} intervention{autresInterventions.length > 0 ? 's' : ''}
              </span>
            </h3>
            <ul className="space-y-2">
              {autresInterventions.slice(0, 5).map((i) => (
                <li key={i.id} className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-foreground">
                      {i.glass_type ? LIBELLE_VITRAGE[i.glass_type] : 'Intervention'}
                    </p>
                    <p className="text-xs text-muted-foreground tabular">
                      {formatDateTime(i.received_at || i.created_at)}
                    </p>
                  </div>
                  <StatusBadge status={i.status} className="shrink-0" />
                </li>
              ))}
            </ul>
          </section>
        )}

        <FicheInfo icone={Briefcase} titre="Dossier" lignes={lignesDossier} />

        <section className="rounded-xl border border-border bg-card p-4">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <Gift className="h-3.5 w-3.5" />
            Bon de remise de cadeau
          </h3>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Cadeau sélectionné : <span className="font-medium text-foreground">{lead.offer || 'à renseigner'}</span>. Le bon reste entièrement vérifiable avant impression.
          </p>
          <Button
            variant="outline"
            className="mt-3 w-full rounded-full"
            onClick={() => setBonCadeauOuvert(true)}
          >
            <Printer className="mr-2 h-4 w-4" />
            Préparer et imprimer
          </Button>
        </section>

        <FicheInfo icone={UserCog} titre="Conseiller" lignes={[
          ['Assigné à', conseiller ? profileName(conseiller) : null],
        ]} />
      </div>
      </div>

      <BonRemiseCadeauDialog
        lead={lead}
        open={bonCadeauOuvert}
        onOpenChange={setBonCadeauOuvert}
      />
    </>
  );
}

function BandeauDoublon({ analyse }: { analyse: AnalyseDoublon }) {
  const doublon = analyse.type === 'doublon';
  const Icone = doublon ? Copy : Award;

  return (
    <div className={cn(
      'flex items-start gap-2.5 rounded-xl border px-4 py-3',
      doublon ? 'border-due/30 bg-due-soft' : 'border-done/30 bg-done-soft'
    )}>
      <Icone className={cn('mt-0.5 h-4 w-4 shrink-0', doublon ? 'text-due' : 'text-done')} />
      <div className="min-w-0">
        <p className={cn('text-sm font-medium', doublon ? 'text-due' : 'text-done')}>
          {doublon ? 'Doublon probable' : 'Client fidèle'}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {doublon
            ? `Une autre demande de cette personne est encore ouverte, reçue il y a ${analyse.jours} jour${(analyse.jours ?? 0) > 1 ? 's' : ''}. Traitez-les ensemble plutôt que de rappeler deux fois.`
            : `Déjà ${(analyse.nb_autres ?? 0) + 1} interventions avec vous. La dernière remonte à ${analyse.jours} jours.`}
        </p>
      </div>
    </div>
  );
}

function ProchaineAction({ lead, tasks, loading, error, onVoirDocuments }: { lead: Lead; tasks: Task[]; loading: boolean; error: boolean; onVoirDocuments: () => void }) {
  const action = nextDossierAction(lead, tasks);
  const enRetard = action ? Date.parse(action.at) < Date.now() : false;
  const attendDocuments = lead.status === 'documents_requested';
  const terminee = Boolean(lead.archived_at || ['lost','converted'].includes(lead.status));

  return (
    <div className={cn(
      'flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-3 sm:px-4',
      enRetard && !terminee ? 'border-urgent/30 bg-urgent-soft' : 'border-primary/20 bg-primary/5',
    )}>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Prochaine action · {statusLabels[lead.status] ?? lead.status}</p>
        <p className={cn('mt-1 text-base font-semibold', enRetard && !terminee ? 'text-urgent' : 'text-foreground')}>
          {terminee ? 'Dossier sorti du suivi commercial' : loading || error ? 'Échéances à vérifier' : action?.label ?? commercialActionForStatus(lead.status)}
        </p>
        {loading || error ? <p className="text-xs text-muted-foreground">{error ? 'Tâches indisponibles, actualisez la fiche.' : 'Lecture des tâches…'}</p>
          : action && !terminee ? <p className="text-xs text-muted-foreground">{enRetard ? 'En retard depuis le' : 'Prévue le'} {formatDateTime(action.at)} · {action.source === 'task' ? 'Tâche programmée' : 'Relance du lead'}</p>
          : !terminee && <p className="text-xs text-muted-foreground">Aucune action commerciale datée enregistrée.</p>}
      </div>
      {!terminee && <div className="flex flex-wrap gap-2">
        {attendDocuments && <Button type="button" size="sm" variant="outline" onClick={onVoirDocuments}>Voir les documents</Button>}
        <Button type="button" size="sm" variant="outline" onClick={() => document.getElementById('dossier-taches')?.scrollIntoView({block:'start'})}>Voir les rappels / programmer</Button>
      </div>}
    </div>
  );
}

function NoteLisible({ note, profiles, recente }: { note: Note; profiles: Profile[]; recente: boolean }) {
  const auteur = profiles.find((profil) => profil.id === note.user_id);
  return (
    <li className={cn('flex min-w-0 items-start gap-2.5 px-3 py-2.5', recente && 'bg-primary/5')}>
      <span aria-hidden className={cn('mt-2 h-2 w-2 shrink-0 rounded-full', recente ? 'bg-primary' : 'bg-muted-foreground/50')} />
      <div className="min-w-0 flex-1 sm:flex sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{note.content}</p>
          {auteur && <p className="mt-1 text-xs text-muted-foreground">{profileName(auteur)}</p>}
        </div>
        <time dateTime={note.created_at} className="mt-1 block shrink-0 text-xs tabular text-muted-foreground">
          {formatDateTime(note.created_at)}
        </time>
      </div>
    </li>
  );
}

function Bloc({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {titre}
      </h3>
      <div className="rounded-xl border border-border bg-card p-4">{children}</div>
    </section>
  );
}

function FicheInfo({
  icone: Icone, titre, lignes,
}: {
  icone: typeof User;
  titre: string;
  lignes: [string, string | null][];
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <Icone className="h-3.5 w-3.5" />
        {titre}
      </h3>
      <dl className="space-y-2">
        {lignes.map(([label, valeur]) => (
          <div key={label} className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0 text-xs text-muted-foreground">{label}</dt>
            <dd
              title={valeur ?? undefined}
              className={cn(
                'min-w-0 break-words text-right text-sm',
                valeur ? 'text-foreground' : 'text-muted-foreground/50'
              )}
            >
              {valeur ?? '—'}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Timeline({
  evenements, chargement, complet,
}: {
  evenements: EvenementTimeline[];
  chargement: boolean;
  complet?: boolean;
}) {
  if (chargement) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}
      </div>
    );
  }

  if (evenements.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        Aucun échange enregistré pour l’instant.
      </p>
    );
  }

  return (
    <ol className={cn('space-y-3', complet && 'border-l border-border pl-4')}>
      {evenements.map((e) => (
        <li key={e.cle} className="flex gap-3">
          <e.icone className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-medium text-foreground">{e.titre}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular">
                {formatDateTime(e.date)}
              </span>
            </div>
            {e.detail && (
              <p className={cn('text-sm text-muted-foreground', !complet && 'truncate')}>
                {e.detail}
              </p>
            )}
            {e.communication && <OnoffRecording communication={e.communication} />}
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * Un lead sans client n'a rien a facturer : la facturation se lit sur la
 * personne, pas sur l'intervention.
 */
function SansClient() {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-10 text-center">
      <Receipt className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
      <p className="text-sm text-muted-foreground">
        Cette intervention n’est rattachée à aucun client : renseignez un
        téléphone ou un email pour retrouver sa facturation.
      </p>
    </div>
  );
}

/**
 * L'onglet Assurance s'appuie sur les donnees Onify recopiees sur la fiche.
 */
function OngletAVenir({ onglet }: { onglet: OngletDossier }) {
  const libelle = ONGLETS.find((o) => o.cle === onglet)?.label ?? onglet;
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
        <FileText className="h-6 w-6 text-muted-foreground" />
      </div>
      <h3 className="text-base font-semibold">{libelle}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        Cette section s’active dès qu’un dossier Onify est détecté. Les données
        viennent enrichir cette même fiche Lead, sans changement de module.
      </p>
    </div>
  );
}
