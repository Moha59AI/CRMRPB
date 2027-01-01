import { journaliserPreparationContact } from '@/services/activity-service';
import { useState, useMemo, useEffect, useCallback } from 'react';
import { fondDepuis } from '@/features/dossier/dossier-constants';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Search, Plus, Sparkles, Table as TableIcon, Columns3, List, Phone, AlertTriangle,
  Archive, ArchiveRestore, Trash2, Clock3, Loader2, DatabaseZap,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { ModuleEmptyState } from '@/components/ModuleEmptyState';
import { ModuleErrorState } from '@/components/ModuleErrorState';
import { useAuth } from '@/features/auth/auth-context';
import { peutSupprimer } from '@/config/permissions';
import { DialogueSuppressionArchives } from './dialogue-suppression-archives';
import { ConfirmerSuppression } from '@/components/ConfirmerSuppression';
import { useMediaQuery } from '@/hooks/use-media-query';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  checkDuplicateLead, createLead, fetchLeads, seedDemoLeads, updateLead, supprimerLead,
  archiverLeadsSelectionnes, changerStatutLeadsSelectionnes, desarchiverLeadsSelectionnes,
} from '@/services/leads-service';
import { fetchProfiles } from '@/services/profiles-service';
import { LeadAddressFields } from './lead-address-fields';
import { messageErreurBase } from '@/lib/erreurs';
import {
  attenteDuLead, COULEUR_ATTENTE, LIBELLE_NIVEAU,
} from './anciennete';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { OUTILS_DEMO_ACTIFS } from '@/config/features';
import type {
  Lead, Profile,
  LeadStatus, AcquisitionSource, GlassType,
} from '@/types';

import {
  commercialActionForStatus, commercialExitStages, commercialFunnelStages, commercialStageForStatus,
  commercialStatusLabel, leadStatusFilterOptions, leadStatusesForFilter,
  leadStageForStatus, statusSelectOptions, sourceSelectOptions, profileName,
  formatDate, leadName, vehicleLabel, vitrageLabel, LIBELLE_VITRAGE,
} from './lead-shared';
import { leadStageColorStyle, leadStatusColorStyle } from './lead-color-settings';
import { StatusBadge } from './status-badge';
import { SourceBadge } from './source-badge';
import { LeadReferrerField } from './lead-referrer-field';
import { acquisitionSources, acquisitionSourceOptions, isAcquisitionSource } from './acquisition-source';
import { BulkLeadActions } from './bulk-lead-actions';

// ============ MAIN PAGE ============

type ViewMode = 'table' | 'kanban' | 'compact';

/**
 * Depuis combien de temps ce lead attend.
 *
 * Remplace le score, qui valait 0 sur les 568 leads faute d'etre calcule
 * nulle part. L'echelle est celle des relances : rouge au-dela de 48 h,
 * ambre des 4 h, bleu tant que c'est frais, neutre quand c'est pris en
 * charge.
 */
/** Deux lettres pour ancrer l'oeil : un nom se reconnait avant de se lire. */
function initialesLead(lead: Lead): string {
  const mots = [lead.first_name, lead.last_name]
    .map((m) => (m ?? '').trim())
    .filter(Boolean);
  if (mots.length === 0) return '?';
  return mots.slice(0, 2).map((m) => m[0]?.toUpperCase() ?? '').join('') || '?';
}

export function BadgeAttente({ lead, compact }: { lead: Lead; compact?: boolean }) {
  const attente = attenteDuLead(lead);
  return (
    <span
      title={LIBELLE_NIVEAU[attente.niveau]}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-1.5 font-semibold tabular-nums',
        compact ? 'text-[10px] py-0' : 'text-xs py-0.5',
        COULEUR_ATTENTE[attente.niveau],
      )}
    >
      {attente.niveau === 'urgent' && <AlertTriangle className="h-3 w-3" aria-hidden />}
      {attente.libelle}
    </span>
  );
}

export function LeadsPage() {
  const queryClient = useQueryClient();
  const { profile: profileCourant } = useAuth();
  // La table a treize colonnes et passe en liste dense sous 1 400 px. Le
  // pipeline reste toutefois disponible sur tablette/portable : seule la vue
  // telephone est toujours remplacee par la liste compacte.
  const estVueEtroite = useMediaQuery('(max-width: 1399px)');
  const estTelephone = useMediaQuery('(max-width: 767px)');

  // Search with debounce
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Filters
  const [sourceFilter, setSourceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [advisorFilter, setAdvisorFilter] = useState('all');
  const consulteUneSortie = commercialExitStages.some((stage) => stage.key === statusFilter);

  // Une commerciale arrive directement sur le funnel. Les responsables et
  // administrateurs conservent la vue tableau, plus utile au pilotage global.
  const [view, setView] = useState<ViewMode>(() => (
    profileCourant?.role === 'advisor' ? 'kanban' : 'table'
  ));

  const navigate = useNavigate();
  const location = useLocation();

  // Une intervention s'ouvre en surface superposee : la liste reste montee
  // derriere, avec ses filtres et son defilement.
  const ouvrirIntervention = (leadId: string) => {
    navigate(`/interventions/${leadId}`, { state: { background: fondDepuis(location) } });
  };

  // New lead dialog
  const [newLeadOpen, setNewLeadOpen] = useState(false);
  useEffect(() => {
    const etat = location.state as { ouvrirNouveauLead?: boolean } | null;
    if (!etat?.ouvrirNouveauLead) return;
    setNewLeadOpen(true);
    // L'intention est consommée : recharger la page ne doit pas rouvrir le
    // formulaire après que l'utilisateur l'a fermé.
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);

  // Perdu et Cloture sortent le lead du travail actif : un glisser-deposer
  // ou un clic trop rapide ne doit pas suffire a les appliquer.
  const [transitionFinale, setTransitionFinale] = useState<{
    leadId: string;
    nom: string;
    status: LeadStatus;
  } | null>(null);

  // Seeding state
  const [seeding, setSeeding] = useState(false);

  // Les archives se consultent, elles ne se melangent pas a la file de
  // travail : c'est tout l'interet de les avoir sorties.
  const [voirArchives, setVoirArchives] = useState(false);
  const [voirAArchiver, setVoirAArchiver] = useState(false);
  useEffect(() => {
    const etat = location.state as { rechercheDossier?: string } | null;
    if (typeof etat?.rechercheDossier !== 'string') return;
    setSearchInput(etat.rechercheDossier);
    setSearch(etat.rechercheDossier);
    setSourceFilter('all');
    setStatusFilter('all');
    setAdvisorFilter('all');
    setVoirArchives(false);
    setVoirAArchiver(false);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);
  const [selectionArchives, setSelectionArchives] = useState<Set<string>>(new Set());
  const [selectionLeads, setSelectionLeads] = useState<Set<string>>(new Set());
  const [statutLot, setStatutLot] = useState<LeadStatus | ''>('');
  const [suppressionOuverte, setSuppressionOuverte] = useState(false);
  const [aSupprimer, setASupprimer] = useState<Lead | null>(null);

  // Une sélection faite sous un filtre ne doit jamais agir en silence sur des
  // lignes devenues invisibles après un changement de recherche ou de vue.
  useEffect(() => {
    setSelectionArchives(new Set());
    setSelectionLeads(new Set());
    setStatutLot('');
  }, [search, sourceFilter, statusFilter, advisorFilter, voirArchives, voirAArchiver]);

  const suppressionUnitaire = useMutation({
    mutationFn: (id: string) => supprimerLead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['leads-funnel-summary'] });
      queryClient.invalidateQueries({ queryKey: ['relances'] });
      setASupprimer(null);
      toast.success('Lead supprimé');
    },
    onError: (e: Error) => {
      setASupprimer(null);
      toast.error(messageErreurBase(e.message));
    },
  });

  // Queries
  const { data: leads, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['leads', search, sourceFilter, statusFilter, advisorFilter, voirArchives, voirAArchiver],
    queryFn: () => fetchLeads({
      search,
      source: sourceFilter,
      statuses: leadStatusesForFilter(statusFilter),
      assignedUserId: advisorFilter,
      archives: voirArchives,
      plusVieuxQueJours: voirAArchiver ? 2 : undefined,
    }),
  });

  // Les compteurs du funnel restent stables quand on clique sur une etape :
  // la liste est filtree, pas le resume des cinq files commerciales.
  const { data: funnelLeads } = useQuery({
    queryKey: ['leads-funnel-summary', search, sourceFilter, advisorFilter],
    queryFn: () => fetchLeads({
      search,
      source: sourceFilter,
      assignedUserId: advisorFilter,
      archives: false,
    }),
  });

  const { data: profiles } = useQuery({
    queryKey: ['profiles'],
    queryFn: fetchProfiles,
  });

  const advisorMap = useMemo(() => {
    const m = new Map<string, Profile>();
    profiles?.forEach((p) => m.set(p.id, p));
    return m;
  }, [profiles]);

  // Mutations
  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: LeadStatus }) => {
      const { error } = await updateLead(id, { status });
      if (error) throw new Error(error);
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['leads-funnel-summary'] });
      queryClient.invalidateQueries({ queryKey: ['relances'] });
      queryClient.invalidateQueries({ queryKey: ['relances-compteurs'] });
      toast.success(`Étape changée : ${commercialStatusLabel(variables.status)}`);
    },
    onError: (err: Error) => toast.error(messageErreurBase(err.message)),
  });

  const updateStatusLotMutation = useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: LeadStatus }) =>
      changerStatutLeadsSelectionnes(ids, status),
    onSuccess: (nombre, variables) => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['leads-funnel-summary'] });
      queryClient.invalidateQueries({ queryKey: ['relances'] });
      queryClient.invalidateQueries({ queryKey: ['relances-compteurs'] });
      setSelectionLeads(new Set());
      setStatutLot('');
      toast.success(
        `${nombre} fiche${nombre > 1 ? 's' : ''} déplacée${nombre > 1 ? 's' : ''} vers ${commercialStatusLabel(variables.status)}`,
      );
    },
    onError: (err: Error) => toast.error(messageErreurBase(err.message)),
  });

  const mutationArchives = useMutation({
    mutationFn: (ids: string[]) => voirArchives
      ? desarchiverLeadsSelectionnes(ids)
      : archiverLeadsSelectionnes(ids),
    onSuccess: (nombre) => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['leads-funnel-summary'] });
      queryClient.invalidateQueries({ queryKey: ['relances'] });
      queryClient.invalidateQueries({ queryKey: ['relances-compteurs'] });
      setSelectionArchives(new Set());
      toast.success(
        voirArchives
          ? `${nombre} lead${nombre > 1 ? 's' : ''} restauré${nombre > 1 ? 's' : ''}`
          : `${nombre} lead${nombre > 1 ? 's' : ''} archivé${nombre > 1 ? 's' : ''}`,
      );
    },
    onError: (e: Error) => toast.error(messageErreurBase(e.message)),
  });

  const seedMutation = useMutation({
    mutationFn: seedDemoLeads,
    onMutate: () => setSeeding(true),
    onSettled: () => setSeeding(false),
    onSuccess: (data) => {
      if (data.error) {
        toast.error(data.error);
      } else {
        toast.success(`${data.count} lead(s) de démonstration ajouté(s)`);
        queryClient.invalidateQueries({ queryKey: ['leads'] });
        queryClient.invalidateQueries({ queryKey: ['leads-funnel-summary'] });
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleStatusChange = useCallback((leadId: string, newStatus: LeadStatus) => {
    const lead = leads?.find((item) => item.id === leadId);
    const destination = leadStageForStatus(newStatus);
    if (lead && leadStageForStatus(lead.status).key === destination.key) return;

    if (destination.terminal) {
      setTransitionFinale({
        leadId,
        nom: lead ? leadName(lead) : 'Ce lead',
        status: newStatus,
      });
      return;
    }
    updateStatusMutation.mutate({ id: leadId, status: newStatus });
  }, [leads, updateStatusMutation]);

  const basculerSelectionLead = useCallback((leadId: string, actif: boolean) => {
    setSelectionLeads((selectionActuelle) => {
      const prochaineSelection = new Set(selectionActuelle);
      if (actif) prochaineSelection.add(leadId);
      else prochaineSelection.delete(leadId);
      return prochaineSelection;
    });
  }, []);

  const tousLesLeadsSelectionnes = !!leads?.length
    && leads.every((lead) => selectionLeads.has(lead.id));

  const basculerTousLesLeads = useCallback(() => {
    if (!leads) return;
    setSelectionLeads(
      tousLesLeadsSelectionnes ? new Set() : new Set(leads.map((lead) => lead.id)),
    );
  }, [leads, tousLesLeadsSelectionnes]);

  const hasFilters = !!search || sourceFilter !== 'all' || statusFilter !== 'all' || advisorFilter !== 'all';
  const resumeTravail = useMemo(() => {
    const liste = funnelLeads ?? leads ?? [];
    const compter = (key: string) => liste.filter(
      (lead) => commercialStageForStatus(lead.status).key === key,
    ).length;
    return {
      contacter: compter('nouveau'),
      qualifies: compter('qualifie'),
      documents: compter('documents'),
      planifier: compter('onify_ready'),
      rdv: compter('rdv'),
    };
  }, [funnelLeads, leads]);

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setSourceFilter('all');
    setStatusFilter('all');
    setAdvisorFilter('all');
  };

  const afficherArchives = () => {
    setVoirArchives((v) => !v);
    setVoirAArchiver(false);
    setSelectionArchives(new Set());
  };

  const afficherAArchiver = () => {
    setVoirAArchiver((v) => !v);
    setVoirArchives(false);
    setSelectionArchives(new Set());
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <PageHeader
        title="Leads"
        description="Un funnel simple : contacter, qualifier, recevoir les documents, planifier et suivre le rendez-vous"
        compactMobile
        compactWorkArea
        action={
          <div className="flex w-auto items-center gap-1.5 sm:gap-2">
            {/* Outil de developpement : jamais visible en production, et la
                fonction SQL est en plus reservee aux administrateurs. */}
            {OUTILS_DEMO_ACTIFS && (
              <Button
                variant="outline"
                className="rounded-full px-3"
                disabled={seeding}
                onClick={() => seedMutation.mutate()}
                aria-label="Créer des données de démonstration"
              >
                <Sparkles className="h-4 w-4 md:mr-2" />
                <span className="hidden md:inline">Données de démo</span>
              </Button>
            )}
            <Button
              className="rounded-full px-3 sm:px-4"
              onClick={() => setNewLeadOpen(true)}
            >
              <Plus className="mr-1.5 h-4 w-4 sm:mr-2" />
              <span className="md:hidden">Nouveau</span>
              <span className="hidden md:inline">Nouveau lead</span>
            </Button>
          </div>
        }
      />

      <div className="gutter-x pb-2 pt-1">
        <section className="crm-leads-summary" aria-label="Résumé de la file de travail">
          <button
            type="button"
            className="crm-leads-summary__primary"
            aria-pressed={statusFilter === 'nouveau'}
            onClick={() => setStatusFilter((actuel) => actuel === 'nouveau' ? 'all' : 'nouveau')}
          >
            <Sparkles className="h-4 w-4" />
            <span>À contacter</span>
            <strong>{resumeTravail.contacter}</strong>
            <small>appels et rappels</small>
          </button>
          <button
            type="button"
            className="crm-leads-summary__item"
            aria-pressed={statusFilter === 'qualifie'}
            onClick={() => setStatusFilter((actuel) => actuel === 'qualifie' ? 'all' : 'qualifie')}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#d79c45]" />
            <span>Qualifiés</span>
            <strong>{resumeTravail.qualifies}</strong>
          </button>
          <button
            type="button"
            className="crm-leads-summary__item"
            aria-pressed={statusFilter === 'documents'}
            onClick={() => setStatusFilter((actuel) => actuel === 'documents' ? 'all' : 'documents')}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#dc8b61]" />
            <span>Documents</span>
            <strong>{resumeTravail.documents}</strong>
          </button>
          <button
            type="button"
            className="crm-leads-summary__item"
            aria-pressed={statusFilter === 'onify_ready'}
            onClick={() => setStatusFilter((actuel) => actuel === 'onify_ready' ? 'all' : 'onify_ready')}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#4aa66c]" />
            <span>À planifier</span>
            <strong>{resumeTravail.planifier}</strong>
          </button>
          <button
            type="button"
            className="crm-leads-summary__item"
            aria-pressed={statusFilter === 'rdv'}
            onClick={() => setStatusFilter((actuel) => actuel === 'rdv' ? 'all' : 'rdv')}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#4f86d9]" />
            <span>RDV pris</span>
            <strong>{resumeTravail.rdv}</strong>
          </button>
          {(['perdu', 'cloture'] as const).map((sortie) => (
            <button
              key={sortie}
              type="button"
              className="crm-leads-summary__item"
              aria-pressed={statusFilter === sortie}
              onClick={() => {
                setVoirAArchiver(false);
                setStatusFilter((actuel) => actuel === sortie ? 'all' : sortie);
              }}
            >
              <span>{sortie === 'perdu' ? 'Perdus' : 'Clôturés'}</span>
            </button>
          ))}
          {selectionLeads.size > 0 && (
            <div className="crm-leads-summary__selection">
              {selectionLeads.size} sélectionné{selectionLeads.size > 1 ? 's' : ''}
            </div>
          )}
        </section>
      </div>

      {/* Toolbar: view toggle + filters */}
      <div className="crm-leads-toolbar flex flex-wrap items-center gap-2 py-2 sm:gap-3">
        {/* View toggle */}
        <div className="hidden items-center rounded-lg bg-muted p-1 min-[1400px]:inline-flex">
          <ViewToggleButton active={view === 'table'} onClick={() => setView('table')} icon={TableIcon} label="Tableau" />
          <ViewToggleButton active={view === 'kanban'} onClick={() => setView('kanban')} icon={Columns3} label="Pipeline" />
          <ViewToggleButton active={view === 'compact'} onClick={() => setView('compact')} icon={List} label="Liste compacte" />
        </div>

        <div className="hidden h-6 w-px bg-border min-[1400px]:block" />

        {/* Search */}
        <div className="order-first relative w-full min-w-0 min-[1400px]:order-none min-[1400px]:min-w-[200px] min-[1400px]:flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Rechercher un lead"
            placeholder="Nom, téléphone, plaque, réf. Onify…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="rounded-lg pl-9"
          />
        </div>

        {/* Sur telephone, archives et filtres vivent sur un seul rail : ils ne
            prennent plus trois lignes avant le premier lead. */}
        <div className="flex w-full items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin md:w-auto md:flex-wrap md:gap-2 md:overflow-visible md:pb-0">
          <Button
            variant={voirArchives ? 'default' : 'outline'}
            size="sm"
            className="shrink-0 rounded-full"
            onClick={afficherArchives}
          >
            {voirArchives
              ? <ArchiveRestore className="mr-1.5 h-3.5 w-3.5" />
              : <Archive className="mr-1.5 h-3.5 w-3.5" />}
            {voirArchives ? 'Actifs' : 'Archives'}
          </Button>

          {!voirArchives && (
            <Button
              variant={voirAArchiver ? 'default' : 'outline'}
              size="sm"
              className="shrink-0 rounded-full"
              onClick={afficherAArchiver}
            >
              <Clock3 className="mr-1.5 h-3.5 w-3.5" />
              {voirAArchiver ? 'Tous les actifs' : 'À archiver (+2 jours)'}
            </Button>
          )}

          {voirArchives && peutSupprimer(profileCourant?.role ?? null) && (
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 rounded-full text-destructive hover:text-destructive"
              onClick={() => setSuppressionOuverte(true)}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Vider
            </Button>
          )}

          <div className="hidden h-6 w-px shrink-0 bg-border md:block" />

          <Select value={sourceFilter} onValueChange={setSourceFilter}>
            <SelectTrigger className="h-10 w-[132px] shrink-0 rounded-full sm:w-[140px]">
              <SelectValue placeholder="Source" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Toutes sources</SelectItem>
              {acquisitionSourceOptions.map((value) => (
                <SelectItem key={value} value={`acquisition:${value}`}>{acquisitionSources[value].label}</SelectItem>
              ))}
              {sourceSelectOptions.filter((s) => !isAcquisitionSource(s.value)).map((s) => (
                <SelectItem key={s.value} value={s.value}>{s.label} (entrée)</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-10 w-[142px] shrink-0 rounded-full sm:w-[160px]">
              <SelectValue placeholder="Statut" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous statuts</SelectItem>
              {leadStatusFilterOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={advisorFilter} onValueChange={setAdvisorFilter}>
            <SelectTrigger className="h-10 w-[150px] shrink-0 rounded-full sm:w-[170px]">
              <SelectValue placeholder="Conseiller" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous conseillers</SelectItem>
              {profiles?.map((p) => (
                <SelectItem key={p.id} value={p.id}>{profileName(p)}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {hasFilters && (
            <Button variant="ghost" size="sm" className="shrink-0 rounded-full" onClick={clearFilters}>
              Effacer
            </Button>
          )}
        </div>
      </div>

      {!voirArchives && !voirAArchiver && selectionLeads.size > 0 && leads && (
        <BulkLeadActions
          selectionCount={selectionLeads.size}
          totalVisible={leads.length}
          tousSelectionnes={tousLesLeadsSelectionnes}
          statutCible={statutLot}
          enCours={updateStatusLotMutation.isPending}
          onStatutCibleChange={setStatutLot}
          onBasculerTout={basculerTousLesLeads}
          onEffacer={() => {
            setSelectionLeads(new Set());
            setStatutLot('');
          }}
          onAppliquer={(status) => updateStatusLotMutation.mutate({
            ids: [...selectionLeads],
            status,
          })}
        />
      )}

      {/* Content area */}
      <div className="crm-leads-workspace flex-1 overflow-hidden">
        {isLoading && <LoadingState view={view} />}

        {isError && (
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        )}

        {!isLoading && !isError && leads && leads.length === 0 && (
          voirAArchiver ? (
            <ArchiveEmptyState archives={false} />
          ) : voirArchives ? (
            <ArchiveEmptyState archives />
          ) : (
            <EmptyState hasFilters={hasFilters} onClear={clearFilters} />
          )
        )}

        {!isLoading && !isError && leads && leads.length > 0 && (
          <>
            {(voirAArchiver || voirArchives) ? (
              <GestionArchives
                leads={leads}
                archives={voirArchives}
                selection={selectionArchives}
                enCours={mutationArchives.isPending}
                onSelection={setSelectionArchives}
                onOuvrir={(lead) => ouvrirIntervention(lead.id)}
                onValider={() => mutationArchives.mutate([...selectionArchives])}
              />
            ) : estTelephone || consulteUneSortie || (estVueEtroite && view === 'table') ? (
              <ListeMobile
                leads={leads}
                selection={selectionLeads}
                onSelectionChange={basculerSelectionLead}
                onOuvrir={(lead) => ouvrirIntervention(lead.id)}
                onSupprimer={
                  peutSupprimer(profileCourant?.role ?? null) ? setASupprimer : undefined
                }
              />
            ) : view === 'table' ? (
              <LeadsTable
                leads={leads}
                advisorMap={advisorMap}
                selection={selectionLeads}
                tousSelectionnes={tousLesLeadsSelectionnes}
                onSelectionChange={basculerSelectionLead}
                onBasculerTout={basculerTousLesLeads}
                onRowClick={(lead) => ouvrirIntervention(lead.id)}
                onStatusChange={handleStatusChange}
                onSupprimer={
                  peutSupprimer(profileCourant?.role ?? null) ? setASupprimer : undefined
                }
              />
            ) : view === 'kanban' ? (
              <KanbanBoard
                leads={leads}
                selection={selectionLeads}
                onSelectionChange={basculerSelectionLead}
                onStatusChange={handleStatusChange}
                onCardClick={(lead) => ouvrirIntervention(lead.id)}
              />
            ) : (
              <CompactList
                leads={leads}
                selection={selectionLeads}
                onSelectionChange={basculerSelectionLead}
                onRowClick={(lead) => ouvrirIntervention(lead.id)}
              />
            )}
          </>
        )}
      </div>

      <DialogueSuppressionArchives
        ouvert={suppressionOuverte} onOuvertChange={setSuppressionOuverte}
      />

      <AlertDialog
        open={transitionFinale !== null}
        onOpenChange={(ouvert) => !ouvert && setTransitionFinale(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {transitionFinale?.status === 'lost' ? 'Marquer ce lead comme perdu ?' : 'Clôturer ce dossier ?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {transitionFinale?.nom} sortira du parcours actif et des relances.
              {transitionFinale?.status === 'converted'
                ? " Clôturez uniquement quand l’intervention est terminée."
                : ' Le lead pourra être réactivé plus tard.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Annuler</AlertDialogCancel>
            <AlertDialogAction
              className={cn('rounded-full', transitionFinale?.status === 'lost' && 'bg-destructive text-destructive-foreground hover:bg-destructive/90')}
              onClick={() => {
                if (!transitionFinale) return;
                updateStatusMutation.mutate({ id: transitionFinale.leadId, status: transitionFinale.status });
                setTransitionFinale(null);
              }}
            >
              {transitionFinale?.status === 'lost' ? 'Marquer perdu' : 'Clôturer'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ConfirmerSuppression
        ouvert={aSupprimer !== null}
        onOuvertChange={(o) => !o && setASupprimer(null)}
        nom={
          aSupprimer
            ? [aSupprimer.first_name, aSupprimer.last_name].filter(Boolean).join(' ')
              || aSupprimer.phone || 'Sans nom'
            : ''
        }
        consequence="Les notes et tâches de ce lead sont détruites avec lui. Les appels, SMS et rendez-vous sont conservés mais perdent leur lien."
        alternative={
          <>
            L'archiver le retire des listes et des relances sans rien détruire,
            et reste réversible.
          </>
        }
        enCours={suppressionUnitaire.isPending}
        onConfirmer={() => aSupprimer && suppressionUnitaire.mutate(aSupprimer.id)}
      />

      {/* New Lead Dialog */}
      <NewLeadDialog
        open={newLeadOpen}
        onOpenChange={setNewLeadOpen}
        profiles={profiles ?? []}
      />
    </div>
  );
}

function ArchiveEmptyState({ archives }: { archives: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center p-12 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-done-soft">
        {archives
          ? <Archive className="h-7 w-7 text-done" />
          : <CheckCircleArchive />}
      </div>
      <h3 className="text-sm font-semibold text-foreground">
        {archives ? 'Aucune archive' : 'Aucun lead de plus de 2 jours'}
      </h3>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">
        {archives
          ? 'Les leads archivés manuellement apparaîtront ici et pourront être restaurés.'
          : 'La liste active est à jour. Les nouveaux leads apparaîtront ici dès qu’ils dépasseront 2 jours.'}
      </p>
    </div>
  );
}

function CheckCircleArchive() {
  return <ArchiveRestore className="h-7 w-7 text-done" />;
}

function GestionArchives({
  leads, archives, selection, enCours, onSelection, onOuvrir, onValider,
}: {
  leads: Lead[];
  archives: boolean;
  selection: Set<string>;
  enCours: boolean;
  onSelection: (selection: Set<string>) => void;
  onOuvrir: (lead: Lead) => void;
  onValider: () => void;
}) {
  const toutSelectionne = leads.length > 0 && leads.every((lead) => selection.has(lead.id));
  const basculer = (id: string, actif: boolean) => {
    const copie = new Set(selection);
    if (actif) copie.add(id); else copie.delete(id);
    onSelection(copie);
  };
  const basculerTout = () => {
    onSelection(toutSelectionne ? new Set() : new Set(leads.map((lead) => lead.id)));
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-muted/30 px-4 py-3">
        <Checkbox
          checked={toutSelectionne}
          onCheckedChange={basculerTout}
          aria-label="Tout sélectionner"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">
            {archives
              ? `${leads.length} lead${leads.length > 1 ? 's' : ''} dans les archives`
              : `${leads.length} lead${leads.length > 1 ? 's' : ''} arrivé${leads.length > 1 ? 's' : ''} il y a plus de 2 jours`}
          </p>
          <p className="text-xs text-muted-foreground">
            Cochez uniquement ceux que vous voulez {archives ? 'remettre dans le travail actif' : 'retirer des listes et des relances'}.
          </p>
        </div>
        <Button
          size="sm"
          variant={archives ? 'outline' : 'default'}
          className="rounded-full"
          disabled={selection.size === 0 || enCours}
          onClick={onValider}
        >
          {enCours ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : archives ? (
            <ArchiveRestore className="mr-1.5 h-3.5 w-3.5" />
          ) : (
            <Archive className="mr-1.5 h-3.5 w-3.5" />
          )}
          {archives ? 'Restaurer' : 'Archiver'} {selection.size > 0 ? selection.size : ''}
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <ul className="divide-y divide-border">
          {leads.map((lead) => (
            <li key={lead.id} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
              <Checkbox
                checked={selection.has(lead.id)}
                onCheckedChange={(v) => basculer(lead.id, v === true)}
                aria-label={`Sélectionner ${leadName(lead)}`}
              />
              <button
                type="button"
                onClick={() => onOuvrir(lead)}
                className="grid min-w-0 flex-1 gap-x-4 gap-y-1 text-left md:grid-cols-[minmax(180px,2fr)_minmax(120px,1fr)_minmax(130px,1fr)_auto] md:items-center"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">{leadName(lead)}</span>
                  <span className="block truncate text-xs text-muted-foreground tabular">
                    {lead.phone || 'Téléphone non renseigné'}
                  </span>
                </span>
                <span className="hidden truncate text-sm text-muted-foreground md:block">
                  {lead.city || 'Ville non renseignée'}
                </span>
                <span className="text-xs text-muted-foreground tabular">
                  {archives && lead.archived_at
                    ? `Archivé le ${formatDate(lead.archived_at)}`
                    : `Reçu ${libelleAge(lead.arrive_le)}`}
                </span>
                <StatusBadge status={lead.status} className="w-fit shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function libelleAge(date: string): string {
  const jours = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 86_400_000));
  if (jours === 0) return "aujourd’hui";
  if (jours === 1) return 'hier';
  return `il y a ${jours} jours`;
}

function OnifyBadge({ lead, compact = false }: { lead: Lead; compact?: boolean }) {
  if (!lead.onify_glass_case_id && !lead.onify_reference) return null;
  return (
    <span
      title={lead.onify_status_label || lead.onify_work_status_label || 'Dossier Onify synchronisé'}
      className={cn(
        'inline-flex max-w-36 items-center gap-1 truncate rounded-full border border-violet-300/70 bg-violet-50 font-semibold text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300',
        compact ? 'px-1.5 py-0 text-[9px]' : 'px-2 py-0.5 text-[10px]',
      )}
    >
      <DatabaseZap className="h-3 w-3 shrink-0" />
      <span className="truncate">{lead.onify_reference || 'Onify'}</span>
    </span>
  );
}

/**
 * Chaque etape porte la meme couleur dans le tableau, la liste mobile et le
 * pipeline. Le liseré reste visible meme sur un ecran peu contraste. La
 * selection garde la priorite pour ne jamais confondre une fiche cochee avec
 * sa couleur metier.
 */
function couleurLigneLead(status: LeadStatus, selectionnee: boolean): string {
  if (selectionnee) return 'border-l-4 border-primary bg-primary/[0.10] hover:bg-primary/[0.14]';
  void status;
  return 'lead-status-row';
}

/** Meme lecture visuelle dans le pipeline que dans les listes de leads. */
function couleurEntetePipeline(stage: string, survole: boolean): string {
  if (survole) return 'border-primary/40 bg-primary/10';
  void stage;
  return 'lead-stage-header';
}

function couleurCartePipeline(status: LeadStatus, selectionnee: boolean): string {
  if (selectionnee) return 'border-primary bg-primary/[0.10] ring-2 ring-primary/25';
  void status;
  return 'lead-status-card';
}

// ============ VIEW TOGGLE BUTTON ============

function ViewToggleButton({
  active, onClick, icon: Icon, label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-all',
        active
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}

// ============ TABLE VIEW ============

/**
 * Liste en cartes, pour telephone.
 *
 * Le tableau porte huit colonnes : a 375 px, chacune ferait quarante pixels.
 * La carte reprend ce qu'on lit pour decider d'appeler -- qui, quel numero, ou,
 * quel statut, quel vitrage, depuis quand -- et rien d'autre.
 *
 * Le numero est un lien `tel:` distinct de la carte : sur un telephone, ouvrir
 * la fiche et lancer l'appel sont deux gestes differents, et le second doit
 * rester a un doigt.
 */
export function ListeMobile({
  leads, selection, onSelectionChange, onOuvrir, onSupprimer,
}: {
  leads: Lead[];
  selection: Set<string>;
  onSelectionChange: (leadId: string, actif: boolean) => void;
  onOuvrir: (lead: Lead) => void;
  onSupprimer?: (lead: Lead) => void;
}) {
  return (
    <div className="h-full overflow-y-auto overscroll-contain bg-card">
      <ul className="divide-y divide-border">
        {leads.map((lead) => {
          const vehicule = vehicleLabel(lead);
          const contexte = [
            lead.phone,
            lead.city,
            vehicule === '—' ? null : vehicule,
            vitrageLabel(lead),
          ].filter(Boolean).join(' · ');

          return (
            <li
              key={lead.id}
              style={selection.has(lead.id) ? undefined : leadStatusColorStyle(lead.status)}
              className={cn(
                'flex min-h-[64px] items-stretch transition-colors',
                couleurLigneLead(lead.status, selection.has(lead.id)),
              )}
            >
              <div className="flex w-11 shrink-0 items-center justify-center">
                <Checkbox
                  checked={selection.has(lead.id)}
                  onCheckedChange={(valeur) => onSelectionChange(lead.id, valeur === true)}
                  aria-label={`Sélectionner ${leadName(lead)}`}
                />
              </div>
              <button
                type="button"
                onClick={() => onOuvrir(lead)}
                className="min-w-0 flex-1 px-2.5 py-2 text-left active:bg-muted/50"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                    {leadName(lead)}
                  </span>
                  <StatusBadge
                    status={lead.status}
                    className="max-w-[8rem] shrink-0 truncate px-1.5 py-0 text-[9px]"
                  />
                </span>

                <span className="mt-1 flex min-w-0 items-center gap-1.5 overflow-hidden">
                  <SourceBadge source={lead.source} acquisition={lead.acquisition_source}
                    className="max-w-[7rem] shrink-0 overflow-hidden truncate px-1.5 py-0 text-[9px]"
                  />
                  <OnifyBadge lead={lead} compact />
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-[11px] text-muted-foreground',
                      !lead.glass_type && 'italic',
                    )}
                    title={contexte}
                  >
                    {contexte}
                  </span>
                  <BadgeAttente lead={lead} compact />
                </span>
              </button>

              {lead.phone && (
                <a
                  href={`tel:${lead.phone}`}
                  onClick={() => { void journaliserPreparationContact({ leadId: lead.id, type: 'call_outbound', contenu: 'Appel depuis la liste des leads' }).catch((error: Error) => toast.error(error.message)); }}
                  aria-label={`Appeler ${leadName(lead)}`}
                  className="flex w-11 shrink-0 items-center justify-center border-l border-border text-primary active:bg-muted/50"
                >
                  <Phone className="h-4 w-4" />
                </a>
              )}

              {onSupprimer && (
                <button
                  type="button"
                  aria-label={`Supprimer ${leadName(lead)}`}
                  onClick={() => onSupprimer(lead)}
                  className="flex w-11 shrink-0 items-center justify-center border-l border-border text-muted-foreground active:bg-muted/50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LeadsTable({
  leads, advisorMap, selection, tousSelectionnes, onSelectionChange,
  onBasculerTout, onRowClick, onStatusChange, onSupprimer,
}: {
  leads: Lead[];
  advisorMap: Map<string, Profile>;
  selection: Set<string>;
  tousSelectionnes: boolean;
  onSelectionChange: (leadId: string, actif: boolean) => void;
  onBasculerTout: () => void;
  onRowClick: (lead: Lead) => void;
  onStatusChange: (leadId: string, status: LeadStatus) => void;
  /** Absent quand le role ne permet pas de supprimer. */
  onSupprimer?: (lead: Lead) => void;
}) {
  return (
    <div className="h-full overflow-y-auto bg-card">
      <Table className="crm-leads-table table-fixed md:min-w-[1580px]">
        <colgroup>
          <col className="w-11" />
          <col className="w-[88px]" />
          <col className="w-[250px]" />
          <col className="w-[128px]" />
          <col className="w-[138px]" />
          <col className="w-[165px]" />
          <col className="w-[128px]" />
          <col className="w-[170px]" />
          <col className="w-[145px]" />
          <col className="w-[132px]" />
          <col className="w-[142px]" />
          <col className="w-[78px]" />
          {onSupprimer && <col className="w-10" />}
        </colgroup>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-11 px-3">
              <Checkbox
                checked={tousSelectionnes ? true : selection.size > 0 ? 'indeterminate' : false}
                onCheckedChange={onBasculerTout}
                aria-label="Sélectionner tous les leads visibles"
              />
            </TableHead>
            <TableHead className="text-xs">Date</TableHead>
            <TableHead className="text-xs">Nom</TableHead>
        <TableHead className="text-xs">Téléphone</TableHead>
        <TableHead className="text-xs">Ville</TableHead>
        <TableHead className="text-xs">Véhicule</TableHead>
        <TableHead className="text-xs">Vitrage</TableHead>
        <TableHead className="text-xs">Cadeau</TableHead>
        <TableHead className="text-xs">Source</TableHead>
        <TableHead className="text-xs">Statut</TableHead>
        <TableHead className="text-xs">Conseiller</TableHead>
        <TableHead className="text-xs text-right">Attente</TableHead>
        {onSupprimer && <TableHead className="w-10" />}
      </TableRow>
    </TableHeader>
    <TableBody>
      {leads.map((lead) => {
        const advisor = lead.assigned_user_id ? advisorMap.get(lead.assigned_user_id) : null;
        return (
          <TableRow
            key={lead.id}
            style={selection.has(lead.id) ? undefined : leadStatusColorStyle(lead.status)}
            className={cn(
              'h-14 cursor-pointer',
              couleurLigneLead(lead.status, selection.has(lead.id)),
            )}
            onClick={() => onRowClick(lead)}
          >
            <TableCell className="w-11 px-3" onClick={(e) => e.stopPropagation()}>
              <Checkbox
                checked={selection.has(lead.id)}
                onCheckedChange={(valeur) => onSelectionChange(lead.id, valeur === true)}
                aria-label={`Sélectionner ${leadName(lead)}`}
              />
            </TableCell>
            <TableCell className="whitespace-nowrap text-xs font-medium text-foreground/65">
              {formatDate(lead.received_at || lead.created_at)}
            </TableCell>
            <TableCell className="overflow-hidden whitespace-nowrap">
              <span className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface text-[10px] font-semibold text-muted-foreground"
                >
                  {initialesLead(lead)}
                </span>
                <span className="min-w-0 overflow-hidden">
                  <span className="block truncate text-sm font-bold text-foreground" title={leadName(lead)}>{leadName(lead)}</span>
                  <OnifyBadge lead={lead} compact />
                </span>
              </span>
            </TableCell>
            <TableCell className="whitespace-nowrap text-sm font-medium text-foreground/75">
              {lead.phone || '—'}
            </TableCell>
            <TableCell className="truncate whitespace-nowrap text-sm text-foreground/75" title={lead.city ?? undefined}>
              {lead.city || '—'}
            </TableCell>
            <TableCell className="truncate whitespace-nowrap text-sm text-foreground/75" title={vehicleLabel(lead)}>
              {vehicleLabel(lead)}
            </TableCell>
            <TableCell className="whitespace-nowrap text-sm text-foreground/75">
              <span className={cn(!lead.glass_type && 'italic text-muted-foreground/70')}>
                {vitrageLabel(lead)}
              </span>
            </TableCell>
            <TableCell className="truncate whitespace-nowrap text-sm text-foreground/75" title={lead.offer ?? undefined}>
              {lead.offer || '—'}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <SourceBadge source={lead.source} acquisition={lead.acquisition_source} />
            </TableCell>
            <TableCell className="whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="inline-flex items-center gap-1 whitespace-nowrap outline-none">
                    <StatusBadge status={lead.status} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                  <DropdownMenuLabel className="text-xs">Changer le statut</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {statusSelectOptions.map((opt) => (
                    <DropdownMenuItem
                      key={opt.value}
                      onClick={() => onStatusChange(lead.id, opt.value)}
                      disabled={leadStageForStatus(lead.status).targetStatus === opt.value}
                      className={cn(
                        leadStageForStatus(lead.status).targetStatus === opt.value && 'font-semibold',
                      )}
                    >
                      <span
                        className="lead-status-dot mr-2 h-2 w-2 rounded-full"
                        style={leadStatusColorStyle(opt.value)}
                      />
                      {opt.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </TableCell>
            <TableCell className="whitespace-nowrap text-sm text-foreground/75">
              {advisor ? profileName(advisor) : <span className="text-foreground/50">Non assigné</span>}
            </TableCell>
            <TableCell className="text-right">
              <BadgeAttente lead={lead} />
            </TableCell>
            {onSupprimer && (
              <TableCell className="pr-2 text-right">
                <Button
                  variant="ghost" size="sm"
                  className="h-7 w-7 rounded-full p-0 text-muted-foreground hover:text-destructive"
                  aria-label={`Supprimer ${[lead.first_name, lead.last_name].filter(Boolean).join(' ') || 'ce lead'}`}
                  // Sans cela, le clic ouvrirait aussi la fiche.
                  onClick={(e) => { e.stopPropagation(); onSupprimer(lead); }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </TableCell>
            )}
          </TableRow>
        );
      })}
    </TableBody>
  </Table>
</div>
  );
}

// ============ KANBAN VIEW ============

function KanbanBoard({
  leads, selection, onSelectionChange, onStatusChange, onCardClick,
}: {
  leads: Lead[];
  selection: Set<string>;
  onSelectionChange: (leadId: string, actif: boolean) => void;
  onStatusChange: (leadId: string, status: LeadStatus) => void;
  onCardClick: (lead: Lead) => void;
}) {
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const leadsByStage = useMemo(() => {
    const m = new Map<string, Lead[]>();
    commercialFunnelStages.forEach((stage) => m.set(stage.key, []));
    leads.forEach((l) => {
      const arr = m.get(commercialStageForStatus(l.status).key);
      if (arr) arr.push(l);
    });
    return m;
  }, [leads]);

  const sortiesMasquees = useMemo(
    () => leads.filter((lead) => !commercialFunnelStages.some(
      (stage) => stage.statuses.includes(lead.status),
    )).length,
    [leads],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mx-4 mt-3 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-surface px-3 py-2 text-[11px] text-muted-foreground">
        <strong className="font-semibold text-foreground">5 étapes commerciales</strong>
        <span>NRP reste dans « À contacter »</span>
        {sortiesMasquees > 0 && (
          <span className="ml-auto font-medium">
            Retrouvez les dossiers sortis du pipeline dans les filtres.
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden">
        <div className="flex h-full gap-3 p-4">
        {commercialFunnelStages.map((stage) => {
          const colLeads = leadsByStage.get(stage.key) ?? [];
          return (
            <div
              key={stage.key}
              className="flex w-72 shrink-0 flex-col"
              onDragOver={(e) => {
                if (stage.automated) return;
                e.preventDefault();
                setDragOverColumn(stage.key);
              }}
              onDragLeave={(e) => {
                if (e.currentTarget === e.target) setDragOverColumn(null);
              }}
              onDrop={(e) => {
                if (stage.automated) return;
                e.preventDefault();
                const leadId = e.dataTransfer.getData('text/plain');
                setDragOverColumn(null);
                setDraggingId(null);
                if (leadId) onStatusChange(leadId, stage.targetStatus);
              }}
            >
              {/* L'etape et son effectif tenaient dans une pastille grise,
                  la description sur une ligne detachee en dessous. Les deux
                  forment un seul bloc : on lit l'etape, puis ce qu'elle
                  attend, sans chercher le lien. */}
              <div
                style={dragOverColumn === stage.key ? undefined : leadStageColorStyle(stage.key)}
                className={cn(
                  'mb-2 rounded-xl border px-3 py-2.5 transition-colors',
                  couleurEntetePipeline(stage.key, dragOverColumn === stage.key),
                )}
              >
                <div className="flex items-center gap-2">
                  <h3 className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                    {stage.label}
                  </h3>
                  <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">
                    {colLeads.length}
                  </span>
                </div>
                <div className="mt-1 flex items-start gap-2 text-[11px] leading-snug text-faint">
                  <p className="min-w-0 flex-1">{stage.description}</p>
                  {stage.automated && (
                    <span className="shrink-0 rounded-full border border-border bg-card px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Auto
                    </span>
                  )}
                </div>
              </div>

              {/* Column body */}
              <div
                className={cn(
                  'flex-1 space-y-2 overflow-y-auto rounded-xl px-1 pb-2 pt-1 transition-colors',
                  dragOverColumn === stage.key && 'bg-primary/[0.04]',
                )}
              >
                {colLeads.length === 0 && (
                  <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center">
                    <p className="text-xs text-faint">
                      {dragOverColumn === stage.key
                        ? 'Déposer ici'
                        : stage.automated
                          ? 'Alimenté automatiquement'
                          : 'Aucun lead'}
                    </p>
                  </div>
                )}
                {colLeads.map((lead) => (
                  <KanbanCard
                    key={lead.id}
                    lead={lead}
                    selectionne={selection.has(lead.id)}
                    isDragging={draggingId === lead.id}
                    onSelectionChange={(actif) => onSelectionChange(lead.id, actif)}
                    onDragStart={() => setDraggingId(lead.id)}
                    onDragEnd={() => { setDraggingId(null); setDragOverColumn(null); }}
                    onClick={() => onCardClick(lead)}
                  />
                ))}
              </div>
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
}

export function KanbanCard({
  lead, selectionne, isDragging, onSelectionChange, onDragStart, onDragEnd, onClick,
}: {
  lead: Lead;
  selectionne?: boolean;
  isDragging: boolean;
  onSelectionChange?: (actif: boolean) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onClick: () => void;
}) {
  const vehicule = lead.vehicle_make || lead.vehicle_model ? vehicleLabel(lead) : null;

  return (
    <div
      draggable
      style={selectionne ? undefined : leadStatusColorStyle(lead.status)}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', lead.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onClick={onClick}
      className={cn(
        'group cursor-grab rounded-xl border p-3 shadow-sm',
        'transition-[box-shadow,transform,border-color] duration-200',
        'hover:-translate-y-0.5 hover:shadow-lg',
        'active:cursor-grabbing active:translate-y-0',
        couleurCartePipeline(lead.status, selectionne === true),
        isDragging && 'rotate-1 opacity-40 shadow-none',
      )}
    >
      {/* Une identite, pas une liste de champs : la pastille ancre l'oeil et
          le nom tient la premiere ligne a lui seul. */}
      <div className="flex items-center gap-2.5">
        {onSelectionChange && (
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Checkbox
              checked={selectionne === true}
              onCheckedChange={(valeur) => onSelectionChange(valeur === true)}
              aria-label={`Sélectionner ${leadName(lead)}`}
            />
          </span>
        )}
        <span
          aria-hidden
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface text-[11px] font-semibold text-muted-foreground"
        >
          {initialesLead(lead)}
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold leading-tight text-foreground">
          {leadName(lead)}
        </p>
        <BadgeAttente lead={lead} compact />
      </div>

      {/* Les coordonnees tenaient sur quatre lignes grises identiques. Une
          seule ligne, des separateurs, et l'oeil ne relit plus la meme
          chose quatre fois. */}
      {(lead.phone || lead.city) && (
        <p className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          {lead.phone && (
            <span className="flex items-center gap-1 tabular-nums">
              <Phone className="h-3 w-3 shrink-0" aria-hidden />{lead.phone}
            </span>
          )}
          {lead.phone && lead.city && <span className="text-border-strong">·</span>}
          {lead.city && <span className="truncate">{lead.city}</span>}
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <SourceBadge source={lead.source} acquisition={lead.acquisition_source} />
        <OnifyBadge lead={lead} compact />
        <span
          className={cn(
            'rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-medium',
            lead.glass_type ? 'text-muted-foreground' : 'italic text-faint',
          )}
        >
          {vitrageLabel(lead)}
        </span>
        {vehicule && (
          <span className="truncate rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
            {vehicule}
          </span>
        )}
      </div>

      <div className="mt-2.5 flex items-center gap-1.5 border-t border-border pt-2 text-[11px]">
        <span className="font-medium text-muted-foreground">Prochaine action</span>
        <span className="text-border-strong">·</span>
        <strong className="truncate font-semibold text-foreground">
          {commercialActionForStatus(lead.status)}
        </strong>
      </div>
    </div>
  );
}

// ============ COMPACT LIST VIEW ============

export function CompactList({
  leads, selection, onSelectionChange, onRowClick,
}: {
  leads: Lead[];
  selection?: Set<string>;
  onSelectionChange?: (leadId: string, actif: boolean) => void;
  onRowClick: (lead: Lead) => void;
}) {
  const selectionActive = selection ?? new Set<string>();

  return (
    <div className="h-full overflow-y-auto">
      <div className="divide-y divide-border">
        {leads.map((lead) => (
          <div
            key={lead.id}
            style={selectionActive.has(lead.id) ? undefined : leadStatusColorStyle(lead.status)}
            className={cn(
              'flex items-stretch transition-colors',
              couleurLigneLead(lead.status, selectionActive.has(lead.id)),
            )}
          >
            {onSelectionChange && (
              <div className="flex w-12 shrink-0 items-center justify-center">
                <Checkbox
                  checked={selectionActive.has(lead.id)}
                  onCheckedChange={(valeur) => onSelectionChange(lead.id, valeur === true)}
                  aria-label={`Sélectionner ${leadName(lead)}`}
                />
              </div>
            )}
            <button
              type="button"
              onClick={() => onRowClick(lead)}
              className="group flex min-w-0 flex-1 items-center gap-3 px-6 py-2.5 text-left"
            >
              <span
                aria-hidden
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface text-[10px] font-semibold text-muted-foreground transition-colors group-hover:bg-card"
              >
                {initialesLead(lead)}
              </span>
              <span className="w-[190px] shrink-0 truncate text-sm font-semibold text-foreground">
                {leadName(lead)}
              </span>
              <span className="w-[120px] shrink-0 truncate text-xs tabular-nums text-muted-foreground">
                {lead.phone || '—'}
              </span>
              <span className="flex-1 truncate text-xs text-muted-foreground">
                {lead.city || '—'}
              </span>
              <span className={cn('w-[130px] shrink-0 truncate text-xs', lead.glass_type ? 'text-muted-foreground' : 'italic text-faint')}>
                {vitrageLabel(lead)}
              </span>
              <SourceBadge source={lead.source} acquisition={lead.acquisition_source} className="shrink-0" />
              <OnifyBadge lead={lead} compact />
              <StatusBadge status={lead.status} className="shrink-0" />
              <BadgeAttente lead={lead} compact />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}


// ============ NEW LEAD DIALOG ============

function NewLeadDialog({
  open, onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profiles: Profile[];
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    phone: '',
    email: '',
    // L'adresse complete, et non plus la seule ville : c'est ce qui permet a
    // l'intervention d'apparaitre au bon endroit sur la carte de l'agenda.
    address: '',
    city: '',
    postal_code: '',
    citycode: null as string | null,
    latitude: null as number | null,
    longitude: null as number | null,
    geo_precision: null as 'exact' | 'approximatif' | null,
    vehicle_registration: '',
    vehicle_make: '',
    vehicle_model: '',
    glass_type: null as GlassType | null,
    acquisition_source: '' as AcquisitionSource | '',
    referrer_lead_id: null as string | null,
    insurance: '',
    offer: '',
  });

  // Duplicate check
  const { data: duplicates } = useQuery({
    queryKey: ['lead-dup-check', form.phone, form.email, form.vehicle_registration],
    queryFn: () => checkDuplicateLead({
      phone: form.phone || undefined,
      email: form.email || undefined,
      vehicle_registration: form.vehicle_registration || undefined,
    }),
    enabled: open && !!(form.phone || form.email || form.vehicle_registration),
  });

  const createMutation = useMutation({
    mutationFn: () => {
      if (!isAcquisitionSource(form.acquisition_source)) throw new Error('Choisissez une source ou Source inconnue.');
      return createLead({
        ...form,
        source: 'manual',
        acquisition_source: form.acquisition_source,
        referrer_lead_id: form.acquisition_source === 'referral' ? form.referrer_lead_id : null,
      });
    },
    onSuccess: (data) => {
      if (data.error) {
        toast.error(data.error);
      } else {
        toast.success('Lead créé');
        queryClient.invalidateQueries({ queryKey: ['leads'] });
        queryClient.invalidateQueries({ queryKey: ['leads-funnel-summary'] });
        onOpenChange(false);
        resetForm();
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const resetForm = () => {
    setForm({
      first_name: '', last_name: '', phone: '', email: '',
      address: '', city: '', postal_code: '',
      citycode: null, latitude: null, longitude: null, geo_precision: null,
      vehicle_registration: '', vehicle_make: '', vehicle_model: '',
      glass_type: null,
      acquisition_source: '', referrer_lead_id: null, insurance: '', offer: '',
    });
  };

  const dupFields = new Set(duplicates?.map((d) => d.field) ?? []);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl sm:rounded-xl">
        <DialogHeader>
          <DialogTitle>Nouveau lead</DialogTitle>
          <DialogDescription>Créer un lead manuellement</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 max-h-[70vh] overflow-y-auto">
          {/* Name */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Prénom</Label>
              <Input
                value={form.first_name}
                onChange={(e) => setForm({ ...form, first_name: e.target.value })}
                className="rounded-lg"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Nom</Label>
              <Input
                value={form.last_name}
                onChange={(e) => setForm({ ...form, last_name: e.target.value })}
                className="rounded-lg"
              />
            </div>
          </div>

          {/* Contact */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Téléphone</Label>
              <Input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={cn('rounded-lg', dupFields.has('phone') && 'border-due/40')}
              />
              {dupFields.has('phone') && (
                <p className="text-[10px] text-due flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" /> Doublon possible
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Email</Label>
              <Input
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={cn('rounded-lg', dupFields.has('email') && 'border-due/40')}
              />
              {dupFields.has('email') && (
                <p className="text-[10px] text-due flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" /> Doublon possible
                </p>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border p-3 space-y-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Adresse principale
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Elle sera aussi utilisée comme adresse d'intervention par défaut.
              </p>
            </div>
            <LeadAddressFields
              idPrefix="new-lead-main"
              value={form}
              onUpdate={(updates) => setForm((courant) => ({
                ...courant,
                ...updates,
                address: updates.address ?? courant.address,
                postal_code: updates.postal_code ?? courant.postal_code,
                city: updates.city ?? courant.city,
              }))}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="new-lead-source" className="text-xs font-semibold">Source</Label>
            <Select
              required
              value={form.acquisition_source}
              onValueChange={(value) => {
                if (isAcquisitionSource(value)) setForm((current) => ({
                  ...current, acquisition_source: value,
                  referrer_lead_id: value === 'referral' ? current.referrer_lead_id : null,
                }));
              }}
            >
              <SelectTrigger id="new-lead-source" className="rounded-lg" aria-describedby="new-lead-source-help">
                <SelectValue placeholder="Choisir une source">
                  {form.acquisition_source && (
                    <span className={cn(
                      'inline-flex items-center gap-2 rounded-full border px-2 py-0.5 text-sm',
                      acquisitionSources[form.acquisition_source].color,
                    )}>
                      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', acquisitionSources[form.acquisition_source].dot)} />
                      {acquisitionSources[form.acquisition_source].label}
                    </span>
                  )}
                </SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" className="max-w-[calc(100vw-2rem)]">
                {acquisitionSourceOptions.map((value) => {
                  const option = acquisitionSources[value];
                  return (
                    <SelectItem key={value} value={value} textValue={option.label} className="min-h-11">
                      <span className="flex items-center gap-2">
                        <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-full', option.dot)} />
                        <span className="flex min-w-0 flex-col">
                          <span className="font-medium">{option.label}</span>
                          <span className="text-xs text-muted-foreground">{option.description}</span>
                        </span>
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            <p id="new-lead-source-help" className="text-xs text-muted-foreground">
              Comment nous avez-vous connus ?
            </p>
          </div>

          {form.acquisition_source === 'referral' && (
            <LeadReferrerField id="new-lead-referrer" value={form.referrer_lead_id}
              disabled={createMutation.isPending}
              onChange={(value) => setForm((current) => ({ ...current, referrer_lead_id: value }))} />
          )}

          {/* Vehicle */}
          <div className="rounded-lg border border-border p-3 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Véhicule</p>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Immat.</Label>
                <Input
                  value={form.vehicle_registration}
                  onChange={(e) => setForm({ ...form, vehicle_registration: e.target.value })}
                  className={cn('rounded-lg', dupFields.has('vehicle_registration') && 'border-due/40')}
                />
                {dupFields.has('vehicle_registration') && (
                  <p className="text-[10px] text-due flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" /> Doublon
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Marque</Label>
                <Input
                  value={form.vehicle_make}
                  onChange={(e) => setForm({ ...form, vehicle_make: e.target.value })}
                  className="rounded-lg"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Modèle</Label>
                <Input
                  value={form.vehicle_model}
                  onChange={(e) => setForm({ ...form, vehicle_model: e.target.value })}
                  className="rounded-lg"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Vitrage concerné</Label>
              <Select
                value={form.glass_type ?? undefined}
                onValueChange={(value) => setForm({ ...form, glass_type: value as GlassType })}
              >
                <SelectTrigger className="rounded-lg">
                  <SelectValue placeholder="Sélectionner le vitrage" />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(LIBELLE_VITRAGE).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Insurance & offer */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Assurance</Label>
              <Input
                value={form.insurance}
                onChange={(e) => setForm({ ...form, insurance: e.target.value })}
                className="rounded-lg"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Offre</Label>
              <Input
                value={form.offer}
                onChange={(e) => setForm({ ...form, offer: e.target.value })}
                className="rounded-lg"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" className="rounded-full" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button
            className="rounded-full"
            onClick={() => createMutation.mutate()}
            disabled={createMutation.isPending || !form.acquisition_source || (!form.first_name && !form.last_name && !form.phone)}
          >
            {createMutation.isPending ? 'Création...' : 'Créer le lead'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}


// ============ LOADING / ERROR / EMPTY STATES ============

function LoadingState({ view }: { view: ViewMode }) {
  if (view === 'kanban') {
    return (
      <div className="h-full overflow-x-auto p-4">
        <div className="flex gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="w-72 shrink-0 space-y-2">
              <Skeleton className="h-9 w-full rounded-lg" />
              {Array.from({ length: 3 }).map((_, j) => (
                <Skeleton key={j} className="h-20 w-full rounded-lg" />
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (view === 'compact') {
    return (
      <div className="p-0">
        {Array.from({ length: 10 }).map((_, i) => (
          <Skeleton key={i} className="h-11 w-full rounded-none" />
        ))}
      </div>
    );
  }
  return (
    <div className="p-6 space-y-2">
      {Array.from({ length: 8 }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full rounded-lg" />
      ))}
    </div>
  );
}

function ErrorState({ message, onRetry }: { message?: string; onRetry: () => void }) {
  return (
    <ModuleErrorState
      title="Leads indisponibles"
      description={message || 'Erreur de chargement'}
      onRetry={onRetry}
      className="h-full"
    />
  );
}

function EmptyState({ hasFilters, onClear }: { hasFilters: boolean; onClear: () => void }) {
  return (
    <ModuleEmptyState
      icon={Search}
      title={hasFilters ? 'Aucun résultat' : 'Aucun lead pour le moment'}
      description={hasFilters
        ? 'Essayez de modifier vos filtres de recherche.'
        : 'Les leads reçus depuis Meta Lead Ads et les webhooks apparaîtront ici.'}
      action={hasFilters ? (
        <Button variant="outline" className="rounded-full" onClick={onClear}>
          Effacer les filtres
        </Button>
      ) : undefined}
      className="h-full"
    />
  );
}
