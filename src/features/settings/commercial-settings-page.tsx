import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Target } from 'lucide-react';
import { useAuth } from '@/features/auth/auth-context';
import { ModuleHero } from '@/components/ModuleHero';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EtatErreur } from '@/components/EtatErreur';
import { ListeRdvCommerciaux, ResultatsCommerciaux } from '@/features/today/commercial-dashboard';
import { CLE_COMMERCIALE, fetchAccueilCommercial, setAttributionCommerciale, setObjectifCommercial, setConseillerParDefaut,
  type ObjectifCommercial, type RendezVousCommercial } from '@/features/today/commercial-service';

const panneau = 'rounded-2xl border border-border bg-card p-4';
const selectClass = 'min-h-10 rounded-lg border border-input bg-background px-2 text-sm';
const messageErreur = (e: Error) => toast.error('Modification non enregistrée', { description: e.message });

function ObjectifForm({ conseiller, workspace }: { conseiller: ObjectifCommercial; workspace: string }) {
  const [semaine, setSemaine] = useState(conseiller.semaine);
  const [mois, setMois] = useState(conseiller.mois);
  const qc = useQueryClient();
  const sauvegarder = useMutation({ mutationFn: () => setObjectifCommercial(workspace,conseiller.id,semaine,mois),
    onSuccess: async () => { await qc.invalidateQueries({queryKey:CLE_COMMERCIALE}); toast.success('Objectifs enregistrés'); },
    onError: messageErreur });
  return <form className="flex flex-wrap items-end gap-3 border-t border-border py-3" onSubmit={(e)=>{e.preventDefault();sauvegarder.mutate();}}>
    <p className="w-full font-medium sm:w-40 sm:self-center">{conseiller.nom || 'Conseiller'}</p>
    <label className="text-xs text-muted-foreground">RDV facturés par semaine
      <Input type="number" min={1} max={999} required value={semaine||''} onChange={(e)=>setSemaine(Number(e.target.value))} className="mt-1 w-28" />
    </label>
    <label className="text-xs text-muted-foreground">RDV facturés par mois
      <Input type="number" min={1} max={4000} required value={mois||''} onChange={(e)=>setMois(Number(e.target.value))} className="mt-1 w-28" />
    </label>
    <Button size="sm" type="submit" disabled={sauvegarder.isPending || (semaine===conseiller.semaine&&mois===conseiller.mois)}>Enregistrer</Button>
  </form>;
}

const dateParis = (date: string) => new Date(date).toLocaleDateString('fr-FR',{timeZone:'Europe/Paris',day:'numeric',month:'short'});
function LigneAttribution({ rdv, equipe, workspace }: { rdv: RendezVousCommercial; equipe: ObjectifCommercial[]; workspace: string }) {
  const [conseiller, setConseiller] = useState(rdv.par_defaut ? '' : rdv.advisor_id ?? '');
  const [date, setDate] = useState(rdv.booked_on);
  const qc = useQueryClient();
  const mutation = useMutation({ mutationFn: () => setAttributionCommerciale(workspace,rdv.onify_id,conseiller,date||null),
    onSuccess: async () => { await qc.invalidateQueries({queryKey:CLE_COMMERCIALE}); toast.success(conseiller?'RDV attribué':'Attribution retirée'); },
    onError: messageErreur });
  return <form className="flex flex-wrap items-end gap-3 border-t border-border py-3" onSubmit={(e)=>{e.preventDefault();mutation.mutate();}}>
    <div className="min-w-0 flex-1 basis-full sm:basis-52">
      {rdv.lead_id ? <Link to={`/interventions/${rdv.lead_id}?tab=rdv`} className="block truncate text-sm font-semibold underline-offset-2 hover:underline">{rdv.nom || `Onify ${rdv.onify_id}`}</Link>
        : <a href={`https://app.onify.fr/glass?dossier=${encodeURIComponent(rdv.onify_id)}`} target="_blank" rel="noreferrer" className="block truncate text-sm font-semibold">{rdv.nom || `Onify ${rdv.onify_id}`}</a>}
      <p className="text-xs text-muted-foreground">{rdv.vehicule || 'Véhicule non renseigné'} · Créneau du {dateParis(rdv.start_time)}{rdv.par_defaut && ' · Attribution par défaut'}</p>
    </div>
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">Pris par
      <select className={selectClass} value={conseiller} onChange={(e)=>setConseiller(e.target.value)}>
        <option value="">Non attribué</option>
        {equipe.map((e)=><option key={e.id} value={e.id}>{e.nom || 'Conseiller'}</option>)}
      </select>
    </label>
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">Date de prise
      <Input type="date" value={date} onChange={(e)=>setDate(e.target.value)} />
    </label>
    <Button size="sm" type="submit" disabled={mutation.isPending || (conseiller===(rdv.par_defaut ? '' : rdv.advisor_id??'')&&(!conseiller||date===rdv.booked_on))}>
      {conseiller?'Valider':'Retirer'}
    </Button>
  </form>;
}

function ConseillerParDefaut({ id, equipe, workspace }: { id: string | null; equipe: ObjectifCommercial[]; workspace: string }) {
  const [choix, setChoix] = useState(id ?? '');
  const qc = useQueryClient();
  const sauvegarder = useMutation({mutationFn:()=>setConseillerParDefaut(workspace,choix),
    onSuccess:async()=>{await qc.invalidateQueries({queryKey:CLE_COMMERCIALE});toast.success('Attribution par défaut enregistrée');},
    onError:messageErreur});
  return <form className="mb-3 flex flex-wrap items-end gap-3 rounded-xl bg-muted p-3" onSubmit={(e)=>{e.preventDefault();sauvegarder.mutate();}}>
    <label className="flex flex-col gap-1 text-xs">Conseiller par défaut
      <select value={choix} className={selectClass} onChange={(e)=>setChoix(e.target.value)}>
        <option value="">Aucun</option>
        {equipe.map(e=><option key={e.id} value={e.id}>{e.nom || 'Conseiller'}</option>)}
      </select>
    </label>
    <Button size="sm" type="submit" disabled={sauvegarder.isPending || choix===(id??'')}>Enregistrer</Button>
  </form>;
}

export function CommercialSettingsPage() {
  const { profile } = useAuth();
  const [cible,setCible] = useState('');
  const [periode,setPeriode] = useState<'semaine'|'mois'>('semaine');
  const [attribues,setAttribues] = useState(false);
  const [limite,setLimite] = useState(12);
  const equipe = useQuery({queryKey:[...CLE_COMMERCIALE,'admin','all'],queryFn:()=>fetchAccueilCommercial(),enabled:profile?.role==='admin'});
  const solo = useQuery({queryKey:[...CLE_COMMERCIALE,'admin',cible],queryFn:()=>fetchAccueilCommercial(cible),enabled:profile?.role==='admin'&&Boolean(cible)});
  if (!profile || profile.role!=='admin') return null;
  if (equipe.isPending) return <p className="p-5">Chargement des objectifs commerciaux…</p>;
  if (equipe.isError) return <EtatErreur titre="Objectifs indisponibles" erreur={equipe.error} onReessayer={()=>void equipe.refetch()} />;
  const d=equipe.data;
  const report=cible ? solo.data : d;
  const rang=attribues ? [...new Map([...d.mois.rdv,...d.semaine.rdv].filter(r=>!r.par_defaut).map(r=>[r.onify_id,r])).values()] : d.a_attribuer;
  return <div className="gutter-x gutter-y space-y-4">
    <ModuleHero icon={Target} eyebrow="Réglages · Commercial" title="Objectifs commerciaux" description="Suivi de l’équipe, objectifs individuels et attribution des rendez-vous Onify." />
    <section className={panneau}>
      <h2 className="mb-2 text-lg font-semibold">Objectifs par conseiller</h2>
      {d.equipe.length ? d.equipe.map((c)=><ObjectifForm key={`${c.id}:${c.semaine}:${c.mois}`} conseiller={c} workspace={profile.workspace_id} />)
        : <p className="text-sm text-muted-foreground">Aucun compte conseiller dans cet espace.</p>}
    </section>
    <section className={panneau}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">Résultats commerciaux</h2>
        <select aria-label="Conseiller" className={selectClass} value={cible} onChange={e=>setCible(e.target.value)}>
          <option value="">Toute l’équipe</option>
          {d.equipe.map(c=><option key={c.id} value={c.id}>{c.nom||'Conseiller'}</option>)}
        </select>
        <Button size="sm" variant={periode==='semaine'?'default':'outline'} onClick={()=>setPeriode('semaine')}>Semaine</Button>
        <Button size="sm" variant={periode==='mois'?'default':'outline'} onClick={()=>setPeriode('mois')}>Mois</Button>
      </div>
      {cible&&solo.isError ? <EtatErreur titre="Résultats indisponibles" erreur={solo.error} onReessayer={()=>void solo.refetch()} />
        : report ? <div className="grid gap-5 lg:grid-cols-2"><ResultatsCommerciaux data={report[periode]} /><div><h3 className="mb-2 text-sm font-semibold">RDV facturés</h3><ListeRdvCommerciaux rdv={report[periode].factures} /></div></div>
        : <p className="text-sm text-muted-foreground">Chargement des résultats…</p>}
    </section>
    <section className={panneau}>
      <h2 className="mb-1 text-lg font-semibold">Attribution des rendez-vous</h2>
      <p className="mb-3 text-sm text-muted-foreground">Si un conseiller par défaut est choisi, les RDV sans attribution explicite comptent pour lui. La date proposée est celle du premier enregistrement dans le CRM ; corrige-la si besoin. Aucun changement dans Onify.</p>
      <ConseillerParDefaut key={d.advisor_par_defaut ?? 'aucun'} id={d.advisor_par_defaut} equipe={d.equipe} workspace={profile.workspace_id} />
      <div className="mb-3 flex flex-wrap gap-2">
        <Button size="sm" variant={!attribues?'default':'outline'} onClick={()=>{setAttribues(false);setLimite(12);}}>{d.advisor_par_defaut?'À vérifier':'À attribuer'} · {d.a_attribuer.length}</Button>
        <Button size="sm" variant={attribues?'default':'outline'} onClick={()=>{setAttribues(true);setLimite(12);}}>Déjà attribués</Button>
      </div>
      {rang.length ? rang.slice(0,limite).map(r=><LigneAttribution key={`${r.onify_id}:${r.advisor_id??''}:${r.booked_on}`} rdv={r} equipe={d.equipe} workspace={profile.workspace_id} />)
        : <p className="text-sm text-muted-foreground">Aucun rendez-vous dans cette liste.</p>}
      {rang.length>limite && <Button variant="outline" type="button" onClick={()=>setLimite(limite+12)}>Afficher la suite</Button>}
    </section>
  </div>;
}
