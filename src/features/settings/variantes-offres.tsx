import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { afficherEuros, appliquerVariante, baremeValide, cleModele, lireMontant, offreDuCatalogue, type BaremeOffres, type ModeleOffre, type VarianteOffre } from '@/features/offres/bareme';
import { cleVariantes, sauverVariante, useVariantesOffre, type SaisieVariante } from '@/features/offres/variantes-service';

export function VariantesOffres({ espace, modele, bareme }: { espace: string; modele: ModeleOffre; bareme: BaremeOffres }) {
  const resultat = useVariantesOffre(espace, modele);
  const [edition, setEdition] = useState<string | null>(null);
  const variantes = resultat.data ?? [];
  return <section className="space-y-3" aria-label={`Variantes de ${modele.marque} ${modele.modele}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="font-semibold">{modele.marque} {modele.modele} · Variantes</h3>
        <p className="text-xs text-muted-foreground">L’offre générale reste utilisée si la variante n’est pas identifiée.</p>
      </div>
      {!resultat.isError && !resultat.isPending && <Button type="button" size="sm" variant="outline"
        onClick={() => setEdition(edition === 'nouvelle' ? null : 'nouvelle')}>
        {edition === 'nouvelle' ? 'Annuler l’ajout' : 'Ajouter une variante'}
      </Button>}
    </div>
    {resultat.isPending && <p role="status">Chargement des variantes…</p>}
    {resultat.isError && <p role="alert">Variantes indisponibles. <Button type="button" onClick={() => void resultat.refetch()} variant="link">Réessayer</Button></p>}
    {resultat.isSuccess && !variantes.length && <p className="text-sm text-muted-foreground">Aucune variante. L’offre générale s’applique.</p>}
    {edition === 'nouvelle' && <VarianteForm espace={espace} modele={modele} bareme={bareme} variantes={variantes}
      onEnregistre={() => setEdition(null)} />}
    <ul className="space-y-2">
      {variantes.map(v => {
        const affiche = offreDuCatalogue(appliquerVariante(modele, v), bareme);
        return <li key={v.id} className="space-y-2 rounded-md border bg-background p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <strong className="break-words">{v.generation}</strong>
              <p className="break-words text-xs text-muted-foreground">{v.options_vitrage || 'Toutes options de cette génération'}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold tabular-nums">{v.montant === null ? 'À définir' : !v.active ? 'Désactivée' : affiche ? afficherEuros(affiche.montant) : 'À vérifier'}</span>
              <Button type="button" size="sm" variant="ghost" aria-expanded={edition === v.id}
                aria-label={`Modifier ${v.generation}${v.options_vitrage ? ' · ' + v.options_vitrage : ''}`}
                onClick={() => setEdition(edition === v.id ? null : v.id)}>{edition === v.id ? 'Fermer' : 'Modifier'}</Button>
            </div>
          </div>
          {edition === v.id && <VarianteForm espace={espace} modele={modele} bareme={bareme} variantes={variantes} initiale={v}
            onEnregistre={() => setEdition(null)} />}
        </li>;
      })}
    </ul>
  </section>;
}

function VarianteForm({ espace, modele, bareme, variantes, initiale, onEnregistre }: {
  espace: string; modele: ModeleOffre; bareme: BaremeOffres; variantes: VarianteOffre[]; initiale?: VarianteOffre; onEnregistre: () => void;
}) {
  const uid = useId();
  const client = useQueryClient();
  const [generation, setGeneration] = useState(initiale?.generation ?? '');
  const [options, setOptions] = useState(initiale?.options_vitrage ?? '');
  const [montant, setMontant] = useState(String(initiale?.montant ?? ''));
  const [achat, setAchat] = useState(String(initiale?.reference_achat_ht ?? ''));
  const [active, setActive] = useState(initiale?.montant === null ? true : initiale?.active ?? true);
  const [erreur, setErreur] = useState('');
  const mutation = useMutation({
    mutationFn: (saisie: SaisieVariante) => sauverVariante(espace, modele, saisie, initiale?.id),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: cleVariantes(espace, modele) });
      toast.success('Variante enregistrée');
      onEnregistre();
    },
    onError: (e: Error) => setErreur(e.message),
  });
  const soumettre = (e: FormEvent) => {
    e.preventDefault();
    const valeur = lireMontant(montant);
    const cout = lireMontant(achat);
    if (!cleModele(generation)) { setErreur('Renseigne la génération ou la période.'); return; }
    if (variantes.some(v => v.id !== initiale?.id && cleModele(v.generation) === cleModele(generation)
      && cleModele(v.options_vitrage) === cleModele(options))) {
      setErreur('Cette génération avec ces options existe déjà.'); return;
    }
    const memeMontantInactif = !active && initiale && valeur === initiale.montant;
    if (valeur === null || (!memeMontantInactif && (!baremeValide(bareme) || valeur < bareme.offre_min || valeur > bareme.plafond_superieur))) {
      setErreur('Saisis un montant entre ' + afficherEuros(bareme.offre_min) + ' et ' + afficherEuros(bareme.plafond_superieur) + '.'); return;
    }
    if (achat.trim() && (cout === null || cout <= 0)) { setErreur('Le prix d’achat doit être positif, ou laissé vide.'); return; }
    setErreur('');
    mutation.mutate({ generation: generation.trim(), options_vitrage: options.trim(), montant: valeur, reference_achat_ht: cout, active });
  };
  return <form className="space-y-3 rounded-md border bg-card p-3" onSubmit={soumettre}>
    <fieldset disabled={mutation.isPending} className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <Label htmlFor={uid + '-generation'}>Génération ou période</Label>
        <Input id={uid + '-generation'} value={generation} maxLength={80} placeholder="Ex. II (2019–2023)" onChange={e => setGeneration(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={uid + '-options'}>Options du pare-brise</Label>
        <Input id={uid + '-options'} value={options} maxLength={120} placeholder="Ex. Avec caméra" onChange={e => setOptions(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={uid + '-montant'}>Offre de la variante (€)</Label>
        <Input id={uid + '-montant'} value={montant} inputMode="decimal" onChange={e => setMontant(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={uid + '-achat'}>Prix d’achat HT (facultatif)</Label>
        <Input id={uid + '-achat'} value={achat} inputMode="decimal" onChange={e => setAchat(e.target.value)} />
      </div>
      {initiale && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active}
        onChange={e => setActive(e.target.checked)} /> Utiliser cette variante dans les dossiers</label>}
    </fieldset>
    {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
    <Button size="sm" disabled={mutation.isPending}>Enregistrer la variante</Button>
  </form>;
}
