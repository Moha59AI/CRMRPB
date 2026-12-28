import { toast } from 'sonner';
import { journaliserPreparationContact } from '@/services/activity-service';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, CalendarCheck, ChevronRight, Clock3, Phone, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EtatErreur } from '@/components/EtatErreur';
import { SourceBadge } from '@/features/leads/source-badge';
import { acquisitionSourceOptions, acquisitionSources } from '@/features/leads/acquisition-source';
import { cn } from '@/lib/utils';
import { CLE_COMMERCIALE, fetchAccueilCommercial, type GroupeCommercial, type IndicateursCommerciaux, type LeadPrioritaire, type PeriodeCommerciale, type RendezVousCommercial } from './commercial-service';

const groupes: GroupeCommercial[] = ['rappel', 'nouveau', 'planifier', 'documents'];
const libelles: Record<GroupeCommercial, string> = { rappel: 'Rappels', nouveau: 'Nouveaux', planifier: 'À planifier', documents: 'Pièces' };
const pastilles: Record<GroupeCommercial, string> = { rappel: 'Rappel prioritaire', nouveau: 'Jamais appelé', planifier: 'Dossier complet', documents: 'Pièces attendues' };
const heure = (date: string) => new Date(date).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const dateRdv = (date: string) => new Date(date).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short' });
const panneau = 'min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm';

const libelleRappel = (lead: LeadPrioritaire) =>
  lead.next_action_at ? `${dateRdv(lead.next_action_at)} à ${heure(lead.next_action_at)}` : 'maintenant';

function lienRdvCommerce(rdv: Pick<RendezVousCommercial, 'onify_id' | 'lead_id'>) {
  return rdv.lead_id ? `/interventions/${rdv.lead_id}?tab=rdv` : `https://app.onify.fr/glass?dossier=${encodeURIComponent(rdv.onify_id)}`;
}

export function ListeRdvCommerciaux({ rdv }: { rdv: RendezVousCommercial[] }) {
  if (!rdv.length) return <p className="text-sm text-muted-foreground">Aucun rendez-vous attribué sur cette période.</p>;
  return <ul className="max-h-80 divide-y divide-border overflow-auto pr-1">
    {rdv.map((r) => <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={r.onify_id}>
      <div className="min-w-0">
        {r.lead_id ? <Link to={lienRdvCommerce(r)} className="block truncate text-sm font-medium underline-offset-2 hover:underline">{r.nom || `Dossier ${r.onify_id}`}</Link>
          : <a href={lienRdvCommerce(r)} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium underline-offset-2 hover:underline">{r.nom || `Dossier ${r.onify_id}`}</a>}
        <p className="text-xs text-muted-foreground">{r.vehicule || 'Véhicule non renseigné'} · {r.facture_le ? 'Facturé le' : 'Pris le'} {dateRdv(`${r.facture_le ?? r.booked_on}T12:00:00Z`)}{r.par_defaut && ' · Attribué par défaut'}</p>
      </div>
      <SourceBadge source="manual" acquisition={r.source} />
    </li>)}
  </ul>;
}

function ActionLead({ lead }: { lead: LeadPrioritaire }) {
  const tel = lead.telephone?.replace(/[^+\d]/g, '');
  if ((lead.groupe === 'rappel' || lead.groupe === 'nouveau') && tel && /^\+?\d{6,15}$/.test(tel)) {
    return <Button asChild size="sm" className="min-h-10 rounded-xl">
      <a href={`tel:${tel}`} onClick={() => { void journaliserPreparationContact({ leadId: lead.id, type: 'call_outbound', contenu: 'Appel depuis l’accueil commercial' }).catch((error: Error) => toast.error(error.message)); }} aria-label={`Appeler ${lead.nom || 'le client'}`}><Phone className="size-4" aria-hidden />Appeler</a>
    </Button>;
  }
  if (lead.groupe === 'planifier' && lead.onify_id) {
    return <Button asChild variant="outline" size="sm" className="min-h-10 rounded-xl">
      <a href={`https://app.onify.fr/glass?dossier=${encodeURIComponent(lead.onify_id)}`} target="_blank" rel="noreferrer">
        Onify <ArrowUpRight className="size-4" aria-hidden />
      </a>
    </Button>;
  }
  return <Button asChild variant="outline" size="sm" className="min-h-10 rounded-xl">
    <Link to={`/interventions/${lead.id}${lead.groupe === 'documents' ? '?tab=documents' : ''}`}>
      {lead.groupe === 'documents' ? 'Voir les pièces' : lead.groupe === 'planifier' ? 'Préparer Onify' : 'Ouvrir la fiche'}<ChevronRight className="size-4" aria-hidden />
    </Link>
  </Button>;
}

function CarteLead({ lead }: { lead: LeadPrioritaire }) {
  return <li className={cn('grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-x-3 gap-y-2 rounded-xl border border-border p-3 sm:items-center', lead.groupe === 'rappel' && 'bg-primary/5')}>
    <div className="col-span-2 min-w-0 sm:col-span-1">
      <Link to={`/interventions/${lead.id}`} className="block break-words text-sm font-semibold text-foreground underline-offset-2 hover:underline">
        {lead.nom || 'Lead sans nom'}
      </Link>
      <p className="mt-1 break-words text-xs text-muted-foreground">{lead.vehicule || 'Véhicule non renseigné'}</p>
      {lead.note && <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground" title={lead.note}>{lead.note}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <SourceBadge source="manual" acquisition={lead.source} />
        <span className={cn('rounded-full bg-muted px-2 py-1 text-[11px] font-medium', lead.groupe === 'rappel' && 'text-foreground')}>
          {lead.groupe === 'rappel' ? `Rappel · ${libelleRappel(lead)}` : pastilles[lead.groupe]}
        </span>
      </div>
    </div>
    <div className="col-start-2 justify-self-end"><ActionLead lead={lead} /></div>
  </li>;
}

export function ResultatsCommerciaux({ data }: { data: IndicateursCommerciaux }) {
  const stats = [['Leads reçus', data.recus], ['Joints confirmés', data.joints], ['RDV pris', data.rdv.length], ['Poses confirmées', data.poses], ['RDV facturés', data.factures.length]] as const;
  const max = Math.max(1, ...stats.map(([, value]) => value));
  return <div className="space-y-4">
    <ul className="space-y-3">
      {stats.map(([label, value]) => <li key={label}>
        <div className="mb-1 flex justify-between gap-3 text-sm"><span>{label}</span><strong className="tabular-nums">{value}</strong></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-primary" style={{ width: `${100*value/max}%` }} /></div>
      </li>)}
    </ul>
    <div className="border-t border-border pt-3">
      <h3 className="text-sm font-semibold">RDV par source</h3>
      <ul className="mt-2 space-y-2">
        {acquisitionSourceOptions.map((source) => <li className="flex items-center justify-between gap-2 text-sm" key={source}>
          <span className="inline-flex items-center gap-2"><span className={cn('size-2 rounded-full', acquisitionSources[source].dot)} aria-hidden />
          {acquisitionSources[source].label}</span><span className="font-semibold tabular-nums">{data.rdv.filter((r) => r.source===source).length}</span>
        </li>)}
      </ul>
    </div>
    <p className="text-xs text-muted-foreground">Appels aboutis et poses : uniquement si confirmés dans le CRM. Les totaux suivent les événements de la période, pas nécessairement les mêmes clients.</p>
  </div>;
}

export function CommercialDashboard({ advisorId }: { advisorId: string }) {
  const [groupe, setGroupe] = useState<GroupeCommercial | 'all'>('all');
  const [periode, setPeriode] = useState<PeriodeCommerciale>('semaine');
  const [mobile, setMobile] = useState<'priorites'|'resultats'>('priorites');
  const [detail, setDetail] = useState<PeriodeCommerciale | null>(null);
  const [limite, setLimite] = useState(8);
  const q = useQuery({ queryKey: [...CLE_COMMERCIALE, advisorId], queryFn: () => fetchAccueilCommercial(),
    refetchInterval: 60_000 });
  if (q.isPending) return <div className="space-y-4" aria-label="Chargement des leads et objectifs"><Skeleton className="h-28 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (q.isError) return <EtatErreur titre="Accueil commercial indisponible" erreur={q.error} onReessayer={() => void q.refetch()} />;
  const d = q.data;
  const obj = d.equipe.find((a) => a.id === advisorId);
  const file = groupes.flatMap((g) => d.file.filter((l) => l.groupe===g));
  const visibles = file.filter((l) => groupe==='all'||l.groupe===groupe);
  const premierRappel = file.find((l) => l.groupe==='rappel');
  const compte = (g: GroupeCommercial) => file.find((l) => l.groupe===g)?.taille ?? 0;
  const total = groupes.reduce((acc,g) => acc+compte(g),0);
  return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {(['semaine','mois'] as const).map((p) => {
        const n = d[p].factures.length;
        const max = obj?.[p] ?? (p==='semaine'?17:68);
        return <button type="button" key={p} aria-expanded={detail===p} onClick={() => setDetail(detail===p?null:p)}
          className={cn(panneau,'text-left transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring p-3 sm:p-4')}>
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase text-muted-foreground"><Target className="size-4 text-primary" aria-hidden /> Objectif {p}</span>
          <span className="mt-2 block text-2xl font-bold tabular-nums sm:text-3xl">{n} <span className="text-muted-foreground">/ {max}</span></span>
          <span className="mt-1 block text-xs text-muted-foreground">{n>=max?'Objectif atteint':`${max-n} RDV à facturer`}</span>
          <span className="mt-3 block h-2 overflow-hidden rounded-full bg-muted" aria-hidden><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100,n*100/max)}%` }} /></span>
        </button>;
      })}
      <div className={cn(panneau,'hidden bg-primary/5 lg:block')}>
        <p className="flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground"><Clock3 className="size-4 text-primary" aria-hidden /> Rappel prioritaire</p>
        {premierRappel ? <Link className="mt-2 block rounded-md focus-visible:ring-2 focus-visible:ring-ring" to={`/interventions/${premierRappel.id}`}>
          <span className="block text-lg font-bold">{libelleRappel(premierRappel)}</span>
          <span className="text-sm text-muted-foreground">{premierRappel.nom || 'Ouvrir la fiche'}{premierRappel.vehicule && ` · ${premierRappel.vehicule}`}</span>
        </Link> : <p className="mt-3 text-sm text-muted-foreground">Aucun rappel arrivé à échéance.</p>}
      </div>
    </div>
    {detail && <section className={panneau} aria-label="Rendez-vous facturés">
      <h2 className="mb-2 flex items-center gap-2 font-semibold"><CalendarCheck className="size-4" aria-hidden /> RDV facturés · {detail==='semaine'?'cette semaine':'ce mois'}</h2>
      <ListeRdvCommerciaux rdv={d[detail].factures} />
      <p className="mt-2 text-xs text-muted-foreground">Seule la première facture émise compte, à sa date de facturation. Les brouillons et les avoirs ne comptent pas.</p>
    </section>}
    <div className="flex gap-2 xl:hidden" aria-label="Vues commerciales">
      <Button variant={mobile==='priorites'?'default':'outline'} aria-pressed={mobile==='priorites'} onClick={() => setMobile('priorites')}>À traiter · {total}</Button>
      <Button variant={mobile==='resultats'?'default':'outline'} aria-pressed={mobile==='resultats'} onClick={() => setMobile('resultats')}>Mes résultats</Button>
    </div>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(280px,320px)]">
      <section className={cn(panneau,mobile!=='priorites'&&'hidden xl:block')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">À traiter maintenant</h2>
          <Button asChild size="sm" variant="outline"><Link to="/leads">Tous les leads <ChevronRight className="size-4" aria-hidden /></Link></Button>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">Tes dossiers et les nouveaux leads sans conseiller.</p>
        <div className="mb-3 flex flex-wrap gap-1.5" aria-label="Filtrer les priorités">
          {(['all',...groupes] as const).map((g) => <Button key={g} type="button" size="sm" variant={g===groupe?'default':'outline'} aria-pressed={g===groupe}
            onClick={() => { setGroupe(g); setLimite(8); }} className="rounded-full">{g==='all'?`Tous · ${total}`:`${libelles[g]} · ${compte(g)}`}</Button>)}
        </div>
        {visibles.length ? <ul className="space-y-2">{visibles.slice(0,limite).map((lead)=><CarteLead lead={lead} key={lead.id} />)}</ul>
          : <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">Aucune action dans cette liste pour le moment.</p>}
        {visibles.length>limite && <Button className="mt-3" type="button" variant="outline" onClick={()=>setLimite(limite+8)}>Afficher la suite</Button>}
        <Button className="mt-3" variant="link" asChild><Link to="/relances">Ouvrir toutes les relances</Link></Button>
      </section>
      <section className={cn(panneau,'self-start',mobile!=='resultats'&&'hidden xl:block')}>
        <h2 className="mb-3 text-lg font-semibold">Mes résultats</h2>
        <div className="mb-4 flex flex-wrap gap-2" aria-label="Période des résultats">
          {(['semaine','mois'] as const).map(p=><Button key={p} size="sm" variant={p===periode?'default':'outline'} aria-pressed={p===periode}
            onClick={()=>setPeriode(p)}>{p==='semaine'?'Cette semaine':'Ce mois'}</Button>)}
        </div>
        <ResultatsCommerciaux data={d[periode]} />
      </section>
    </div>
  </div>;
}
