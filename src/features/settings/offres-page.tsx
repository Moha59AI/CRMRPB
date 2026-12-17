import { Fragment, useId, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/auth/auth-context';
import { afficherEuros, BAREME_VIDE, baremeValide, calculerOffreMax, cleModele, existeModeleOffre, lireMontant, offreDuCatalogue, rechercherModelesOffre, type BaremeOffres, type ModeleOffre } from '@/features/offres/bareme';
import { ajouterModeleOffre, cleCatalogueOffres, modifierOffreIndicative, sauverBareme, sauverModeleOffre, useCatalogueOffres } from '@/features/offres/offres-service';

import { VariantesOffres } from './variantes-offres';

const CHAMPS: { cle: keyof BaremeOffres; label: string }[] = [
  { cle: 'offre_min', label: 'Offre minimale (€)' },
  { cle: 'reste_min_ht', label: 'Reste minimum après vitrage et offre (€ HT)' },
  { cle: 'seuil_intermediaire_ttc', label: 'Début du palier intermédiaire (encaissé TTC)' },
  { cle: 'plafond_intermediaire', label: 'Plafond du palier intermédiaire (€)' },
  { cle: 'seuil_superieur_ttc', label: 'Début du palier supérieur (encaissé TTC)' },
  { cle: 'plafond_superieur', label: 'Plafond du palier supérieur (€)' },
  { cle: 'pas', label: 'Pas d’arrondi (€)' },
];

const MODELE_VIDE: ModeleOffre = {
  marque: '', modele: '', options_vitrage: '', reference_encaissee_ttc: null, reference_achat_ht: null, plafond: null, offre_indicative: null,
};

export function OffresPage() {
  const { profile, impersonation } = useAuth();
  const catalogue = useCatalogueOffres(profile?.role === 'admin' && !impersonation ? profile.workspace_id : undefined);
  if (profile?.role !== 'admin' || impersonation) return <p className="p-4">Paramétrage réservé au compte administrateur.</p>;
  const modeles = catalogue.data?.modeles ?? [];
  const bareme = catalogue.data?.bareme;
  if (catalogue.isSuccess && !bareme && !profile.dans_zone_test) {
    return <p className="p-4">Le nouveau barème n’est pas encore activé pour cet espace.</p>;
  }
  return <>
    <PageHeader title="Offres commerciales" description="Consulte et règle le montant de l’offre pour chaque modèle." compactMobile compactWorkArea />
    <div className="mx-auto grid w-full max-w-6xl gap-4 p-3 sm:p-4">
      {catalogue.isPending && <p role="status">Chargement…</p>}
      {catalogue.isError && <p role="alert">Impossible de charger le barème. <Button type="button" variant="link" onClick={() => void catalogue.refetch()}>Réessayer</Button></p>}
      {!catalogue.isPending && !catalogue.isError && <>
        <CatalogueTable key={profile.workspace_id} espace={profile.workspace_id} modeles={modeles} bareme={bareme ?? BAREME_VIDE} />
        <details className="rounded-xl border bg-card p-3">
          <summary className="cursor-pointer p-1 text-sm font-semibold">Réglages du barème général</summary>
          <div className="mt-3">
            <ReglesForm key={profile.workspace_id + JSON.stringify(bareme)} espace={profile.workspace_id} bareme={bareme ?? BAREME_VIDE} />
          </div>
        </details>
      </>}
    </div>
  </>;
}

const cleLigne = (m: ModeleOffre) => JSON.stringify([m.marque, m.modele]);

function CatalogueTable({ espace, modeles, bareme }: { espace: string; modeles: ModeleOffre[]; bareme: BaremeOffres }) {
  const [recherche, setRecherche] = useState('');
  const [edition, setEdition] = useState<string | null>(null);
  const [ajout, setAjout] = useState(false);
  const [variantes, setVariantes] = useState<string | null>(null);
  const [marque, setMarque] = useState('');
  const marques = [...new Set(modeles.map(m => m.marque))].sort((a, b) => a.localeCompare(b, 'fr'));
  const visibles = (cleModele(recherche) ? rechercherModelesOffre(modeles, recherche, modeles.length) : modeles)
    .filter(m => !marque || m.marque === marque).sort((a, b) => a.marque.localeCompare(b.marque, 'fr', { sensitivity: 'base' })
      || a.modele.localeCompare(b.modele, 'fr', { numeric: true, sensitivity: 'base' }));
  return <section className="min-w-0 space-y-4 rounded-xl border bg-card p-3 sm:p-4" aria-labelledby="titre-catalogue-offres">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="titre-catalogue-offres" className="font-semibold">Catalogue des véhicules</h2>
        <p className="text-sm text-muted-foreground">Montants à proposer avant règlement. Le plafond réel est recalculé à partir de l’encaissement confirmé.</p>
      </div>
      <Button type="button" variant="outline" aria-expanded={ajout} onClick={() => { setAjout(!ajout); setEdition(null); setVariantes(null); }}>
        {ajout ? 'Annuler l’ajout' : 'Ajouter un modèle'}
      </Button>
    </div>
    {ajout && <div className="rounded-lg border p-3">
      <ModeleForm espace={espace} modele={MODELE_VIDE} estNouveau modeles={modeles}
        bareme={bareme} onSave={() => { setAjout(false); setRecherche(''); setMarque(''); }} />
    </div>}
    <div className="grid gap-2 sm:grid-cols-3">
      <div className="space-y-1">
        <Label htmlFor="marque-offres">Marque</Label>
        <select id="marque-offres" value={marque} className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
          onChange={event => { setMarque(event.target.value); setEdition(null); setVariantes(null); }}>
          <option value="">Toutes les marques</option>
          {marques.map(m => <option key={m}>{m}</option>)}
        </select>
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor="recherche-offres">Rechercher un véhicule</Label>
        <Input id="recherche-offres" type="search" value={recherche} placeholder="Ex. Peugeot 208"
          onChange={event => { setRecherche(event.target.value); setEdition(null); setVariantes(null); }} />
        <p className="text-xs text-muted-foreground" role="status">{visibles.length} sur {modeles.length} modèles</p>
      </div>
    </div>
    <div className="rounded-lg border sm:overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/50">
          <tr>
            <th scope="col" className="p-2 sm:px-4">Véhicule</th>
            <th scope="col" className="p-2 sm:px-4">Offre catalogue</th>
            <th scope="col" className="p-2"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {!visibles.length && <tr><td colSpan={3} className="p-4 text-muted-foreground">
            {modeles.length ? 'Aucun modèle ne correspond à la recherche.' : 'Aucun modèle dans ce catalogue.'}
          </td></tr>}
          {visibles.map(m => {
            const id = cleLigne(m);
            const ouverte = edition === id;
            const offre = offreDuCatalogue(m, bareme);
            return <Fragment key={id}>
              <tr className="border-t even:bg-muted/20">
                <th scope="row" className="break-words p-2 font-medium sm:px-4">{m.marque} {m.modele}</th>
                <td className="p-2 sm:px-4">
                  {offre ? <>
                    <span className="whitespace-nowrap font-semibold tabular-nums">{afficherEuros(offre.montant)}</span>
                    <span className="block text-xs text-muted-foreground">{offre.origine === 'manuelle' ? 'Fixée' : 'Calculée'}</span>
                  </> : <span className="text-muted-foreground">À définir</span>}
                </td>
                <td className="p-2 text-right">
                  <Button type="button" size="sm" variant="outline" aria-expanded={ouverte}
                    aria-label={(ouverte ? 'Fermer ' : 'Modifier ') + m.marque + ' ' + m.modele}
                    onClick={() => { setEdition(ouverte ? null : id); setAjout(false); setVariantes(null); }}>
                    {ouverte ? 'Fermer' : 'Modifier'}
                  </Button>
                  <Button type="button" className="mt-1 sm:ml-1 sm:mt-0" size="sm" variant="ghost" aria-expanded={variantes === id}
                    aria-label={`Variantes ${m.marque} ${m.modele}`}
                    onClick={() => { setVariantes(variantes === id ? null : id); setEdition(null); setAjout(false); }}>Variantes</Button>
                </td>
              </tr>
              {variantes === id && <tr className="border-t bg-muted/20"><td colSpan={3} className="p-3 sm:p-4">
                <VariantesOffres espace={espace} modele={m} bareme={bareme} />
              </td></tr>}
              {ouverte && <tr className="border-t bg-muted/20"><td colSpan={3} className="space-y-4 p-3 sm:p-4">
                <MontantForm key={String(m.offre_indicative)} espace={espace} modele={m} bareme={bareme} />
                <details>
                  <summary className="cursor-pointer py-1 text-sm text-muted-foreground">Repères de calcul et options du vitrage</summary>
                  <div className="mt-3">
                    <ModeleForm key={JSON.stringify(m)} espace={espace} modele={m} estNouveau={false}
                      modeles={modeles} bareme={bareme} onSave={() => {}} />
                  </div>
                </details>
              </td></tr>}
            </Fragment>;
          })}
        </tbody>
      </table>
    </div>
  </section>;
}

function MontantForm({ espace, modele, bareme }: { espace: string; modele: ModeleOffre; bareme: BaremeOffres }) {
  const client = useQueryClient();
  const [saisie, setSaisie] = useState(String(modele.offre_indicative ?? ''));
  const [erreur, setErreur] = useState('');
  const max = Math.max(bareme.offre_min, Math.min(bareme.plafond_superieur, modele.plafond ?? Infinity));
  const mutation = useMutation({
    mutationFn: (montant: number | null) => modifierOffreIndicative(espace, modele, montant),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: cleCatalogueOffres(espace) });
      toast.success('Offre enregistrée');
    },
    onError: (e: Error) => setErreur(e.message),
  });
  const soumettre = (event: FormEvent) => {
    event.preventDefault();
    setErreur('');
    const montant = lireMontant(saisie);
    if (saisie.trim() && (montant === null || !baremeValide(bareme) || montant < bareme.offre_min || montant > max)) {
      setErreur(baremeValide(bareme)
        ? 'Saisis un montant de ' + afficherEuros(bareme.offre_min) + ' à ' + afficherEuros(max) + '.'
        : 'Enregistre d’abord le barème général.');
      return;
    }
    mutation.mutate(montant);
  };
  return <form onSubmit={soumettre} className="max-w-sm space-y-2">
    <Champ label="Montant fixé avant règlement (€)" value={saisie} onChange={setSaisie} decimal disabled={mutation.isPending} />
    <p className="text-xs text-muted-foreground">Laisse vide pour revenir au calcul automatique quand les repères sont disponibles.</p>
    {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
    <Button size="sm" disabled={mutation.isPending}>Enregistrer le montant</Button>
  </form>;
}

function Champ({ label, value, onChange, decimal, disabled, maxLength }: {
  label: string; value: string; onChange: (v: string) => void; decimal?: boolean; disabled?: boolean; maxLength?: number;
}) {
  const id = useId();
  return <div className="space-y-1">
    <Label htmlFor={id} className="text-xs">{label}</Label>
    <Input id={id} value={value} inputMode={decimal ? 'decimal' : 'text'} disabled={disabled}
      onChange={event => onChange(event.target.value)} maxLength={maxLength} />
  </div>;
}

function ReglesForm({ espace, bareme }: { espace: string; bareme: BaremeOffres }) {
  const client = useQueryClient();
  const [valeurs, setValeurs] = useState<Record<string, string>>(() => Object.fromEntries(CHAMPS.map(c => [c.cle, bareme[c.cle] ? String(bareme[c.cle]) : ''])));
  const [erreur, setErreur] = useState('');
  const mutation = useMutation({
    mutationFn: (saisie: BaremeOffres) => sauverBareme(espace, saisie),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['catalogue-offres', espace] }); toast.success('Barème enregistré'); },
    onError: (e: Error) => setErreur(e.message),
  });
  const soumettre = (event: FormEvent) => {
    event.preventDefault();
    setErreur('');
    const chiffres = CHAMPS.map(c => [c.cle, lireMontant(valeurs[c.cle]) ?? NaN]);
    const saisie = Object.fromEntries(chiffres) as unknown as BaremeOffres;
    if (!baremeValide(saisie)) { setErreur('Vérifie les montants positifs, l’ordre des seuils et celui des plafonds.'); return; }
    mutation.mutate(saisie);
  };
  return <form onSubmit={soumettre} className="space-y-4 rounded-xl border bg-card p-4">
    <div>
      <h2 className="font-semibold">Paliers de l’atelier</h2>
      <p className="text-sm text-muted-foreground">En dessous du premier seuil, l’offre minimale est aussi le plafond. Si ce minimum laisse trop peu de marge, il s’applique quand même et une alerte s’affiche.</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      {CHAMPS.map(c => <Champ key={c.cle} label={c.label} value={valeurs[c.cle]} decimal
        disabled={mutation.isPending} onChange={v => setValeurs(prev => ({ ...prev, [c.cle]: v }))} />)}
    </div>
    {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
    <Button disabled={mutation.isPending}>Enregistrer le barème</Button>
  </form>;
}

const REFERENCES: { cle: 'reference_encaissee_ttc' | 'reference_achat_ht' | 'plafond' | 'offre_indicative'; label: string }[] = [
  { cle: 'reference_encaissee_ttc', label: 'Repère encaissé TTC' },
  { cle: 'reference_achat_ht', label: 'Repère d’achat du pare-brise HT' },
  { cle: 'plafond', label: 'Plafond spécifique au modèle (€)' },
  { cle: 'offre_indicative', label: 'Offre indicative avant règlement (€)' },
];

function ModeleForm({ espace, modele, estNouveau, modeles, bareme, onSave }: {
  espace: string; modele: ModeleOffre; estNouveau: boolean; modeles: ModeleOffre[]; bareme: BaremeOffres; onSave: (m: ModeleOffre) => void;
}) {
  const client = useQueryClient();
  const [champs, setChamps] = useState(() => Object.fromEntries(Object.entries(modele).map(([k, v]) => [k, String(v ?? '')])));
  const [erreur, setErreur] = useState('');
  const actualiser = (cle: string, valeur: string) => setChamps(prev => ({ ...prev, [cle]: valeur }));
  const mutation = useMutation({
    mutationFn: (m: ModeleOffre) => estNouveau ? ajouterModeleOffre(espace, m) : sauverModeleOffre(espace, m),
    onSuccess: async (_r, m) => {
      await client.invalidateQueries({ queryKey: ['catalogue-offres', espace] });
      onSave(m);
      toast.success('Modèle enregistré');
    },
    onError: (e: Error) => setErreur(e.message),
  });
  const simule = calculerOffreMax(bareme, lireMontant(champs.reference_encaissee_ttc),
    lireMontant(champs.reference_achat_ht), 20, lireMontant(champs.plafond));

  const soumettre = (event: FormEvent) => {
    event.preventDefault();
    setErreur('');
    const marque = estNouveau ? champs.marque.trim() : modele.marque;
    const nom = estNouveau ? champs.modele.trim() : modele.modele;
    if (!cleModele(marque) || !cleModele(nom)) { setErreur('Renseigne une marque et un modèle.'); return; }
    if (estNouveau && existeModeleOffre(modeles, marque, nom)) {
      setErreur('Ce modèle est déjà dans le barème. Sélectionne sa ligne pour le modifier.');
      return;
    }
    const refs = Object.fromEntries(REFERENCES.map(c => [c.cle, lireMontant(champs[c.cle])]));
    if (REFERENCES.some(c => (estNouveau || c.cle !== 'offre_indicative') && champs[c.cle].trim() && !(refs[c.cle] !== null && refs[c.cle]! > 0))) {
      setErreur('Les montants renseignés doivent être positifs.');
      return;
    }
    mutation.mutate({
      marque, modele: nom, options_vitrage: champs.options_vitrage.trim(),
      reference_encaissee_ttc: refs.reference_encaissee_ttc,
      reference_achat_ht: refs.reference_achat_ht, plafond: refs.plafond, ...(estNouveau ? { offre_indicative: refs.offre_indicative } : {}),
    });
  };
  return <form onSubmit={soumettre} className="space-y-3">
    {estNouveau && <div className="grid gap-3 sm:grid-cols-2">
      <Champ label="Marque" value={champs.marque} onChange={v => actualiser('marque', v)} maxLength={60} disabled={mutation.isPending} />
      <Champ label="Modèle" value={champs.modele} onChange={v => actualiser('modele', v)} maxLength={100} disabled={mutation.isPending} />
    </div>}
    <Champ label="Options du pare-brise" value={champs.options_vitrage} onChange={v => actualiser('options_vitrage', v)} maxLength={450} disabled={mutation.isPending} />
    {REFERENCES.filter(c => estNouveau || c.cle !== 'offre_indicative').map(c => <Champ key={c.cle} label={c.label} value={champs[c.cle]} decimal
      onChange={v => actualiser(c.cle, v)} disabled={mutation.isPending} />)}
    {simule.statut === 'calcule' && <p className="text-sm font-medium">Plafond sur ces repères : {afficherEuros(simule.montant)}</p>}
    {simule.statut === 'calcule' && simule.margeInsuffisante && <p className="text-sm text-due">Marge sous l’objectif : le minimum s’applique.</p>}
    {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
    <Button disabled={mutation.isPending}>{estNouveau ? 'Ajouter au barème' : 'Enregistrer ce modèle'}</Button>
  </form>;
}
