import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/auth/auth-context';
import { afficherEuros, BAREME_VIDE, baremeValide, calculerOffreMax, cleModele, lireMontant, type BaremeOffres, type ModeleOffre } from '@/features/offres/bareme';
import { sauverBareme, sauverModeleOffre, useCatalogueOffres } from '@/features/offres/offres-service';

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
  const [selection, setSelection] = useState('');
  if (profile?.role !== 'admin' || impersonation) return <p className="p-4">Paramétrage réservé au compte administrateur.</p>;
  const modeles = catalogue.data?.modeles ?? [];
  const modele = modeles.find(m => JSON.stringify([m.marque, m.modele]) === selection);
  const bareme = catalogue.data?.bareme;
  if (catalogue.isSuccess && !bareme && !profile.dans_zone_test) {
    return <p className="p-4">Le nouveau barème n’est pas encore activé pour cet espace.</p>;
  }
  return <>
    <PageHeader title="Offres commerciales" description="Modifie les paliers, le reste à préserver et les plafonds par véhicule." compactMobile compactWorkArea />
    <div className="mx-auto grid w-full max-w-6xl gap-4 p-4 xl:grid-cols-2">
      {catalogue.isPending && <p role="status">Chargement…</p>}
      {catalogue.isError && <p role="alert">Impossible de charger le barème. <Button type="button" variant="link" onClick={() => void catalogue.refetch()}>Réessayer</Button></p>}
      {!catalogue.isPending && !catalogue.isError && <>
        <ReglesForm key={profile.workspace_id + JSON.stringify(bareme)} espace={profile.workspace_id} bareme={bareme ?? BAREME_VIDE} />
        <section className="space-y-4 rounded-xl border bg-card p-4">
          <div>
            <h2 className="font-semibold">Par véhicule</h2>
            <p className="text-sm text-muted-foreground">Une ligne par modèle. Laisse vide ce qui n’est pas vérifié. Un plafond par modèle peut réduire le plafond du palier, sans descendre sous l’offre minimale.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="modele-bareme">Modèle à modifier</Label>
            <select id="modele-bareme" value={selection} onChange={e => setSelection(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="">Ajouter un modèle</option>
              {modeles.map(m => <option key={JSON.stringify([m.marque, m.modele])} value={JSON.stringify([m.marque, m.modele])}>{m.marque} {m.modele}</option>)}
            </select>
          </div>
          <ModeleForm key={profile.workspace_id + selection} espace={profile.workspace_id}
            modele={modele ?? MODELE_VIDE} estNouveau={!modele} modeles={modeles} bareme={bareme ?? BAREME_VIDE}
            onSave={m => setSelection(JSON.stringify([m.marque, m.modele]))} />
        </section>
      </>}
    </div>
  </>;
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
    mutationFn: (m: ModeleOffre) => sauverModeleOffre(espace, m),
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
    if (estNouveau && modeles.some(m => cleModele(m.marque) === cleModele(marque) && cleModele(m.modele) === cleModele(nom))) {
      setErreur('Ce modèle est déjà dans le barème. Sélectionne sa ligne pour le modifier.');
      return;
    }
    const refs = Object.fromEntries(REFERENCES.map(c => [c.cle, lireMontant(champs[c.cle])]));
    if (REFERENCES.some(c => champs[c.cle].trim() && !(refs[c.cle] !== null && refs[c.cle]! > 0))) {
      setErreur('Les montants renseignés doivent être positifs.');
      return;
    }
    mutation.mutate({
      marque, modele: nom, options_vitrage: champs.options_vitrage.trim(),
      reference_encaissee_ttc: refs.reference_encaissee_ttc,
      reference_achat_ht: refs.reference_achat_ht, plafond: refs.plafond, offre_indicative: refs.offre_indicative,
    });
  };
  return <form onSubmit={soumettre} className="space-y-3">
    {estNouveau && <div className="grid gap-3 sm:grid-cols-2">
      <Champ label="Marque" value={champs.marque} onChange={v => actualiser('marque', v)} maxLength={60} disabled={mutation.isPending} />
      <Champ label="Modèle" value={champs.modele} onChange={v => actualiser('modele', v)} maxLength={100} disabled={mutation.isPending} />
    </div>}
    <Champ label="Options du pare-brise" value={champs.options_vitrage} onChange={v => actualiser('options_vitrage', v)} maxLength={450} disabled={mutation.isPending} />
    {REFERENCES.map(c => <Champ key={c.cle} label={c.label} value={champs[c.cle]} decimal
      onChange={v => actualiser(c.cle, v)} disabled={mutation.isPending} />)}
    {simule.statut === 'calcule' && <p className="text-sm font-medium">Plafond sur ces repères : {afficherEuros(simule.montant)}</p>}
    {simule.statut === 'calcule' && simule.margeInsuffisante && <p className="text-sm text-due">Marge sous l’objectif : le minimum s’applique.</p>}
    {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
    <Button disabled={mutation.isPending}>{estNouveau ? 'Ajouter au barème' : 'Enregistrer ce modèle'}</Button>
  </form>;
}
