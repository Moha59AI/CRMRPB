import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/features/auth/auth-context';
import { cn } from '@/lib/utils';
import type { Lead } from '@/types';
import { afficherEuros, cleModele, existeModeleOffre, lireMontant, rechercherModelesOffre, trouverModele, varianteChoisie, type BaremeOffres, type ModeleOffre } from './bareme';
import { ajouterModeleOffre, cleCatalogueOffres, useCatalogueOffres } from './offres-service';
import { useVariantesOffre } from './variantes-service';

interface Props {
  lead: Lead;
  onUpdate: (updates: Partial<Lead>) => void;
  disabled?: boolean;
}

export function ModeleOffreEditor({ lead, onUpdate, disabled }: Props) {
  const id = useId();
  const listeId = `${id}-suggestions`;
  const { profile, impersonation } = useAuth();
  const { data } = useCatalogueOffres(lead.workspace_id);
  const modeles = data?.modeles ?? [];
  const bareme = data?.bareme;
  const famille = trouverModele(modeles, lead.vehicle_make ?? '', lead.vehicle_model ?? '');
  const vitrageCompatible = lead.glass_type == null || lead.glass_type === 'pare_brise';
  const variantes = useVariantesOffre(lead.workspace_id, vitrageCompatible ? famille : null);
  const actives = (variantes.data ?? []).filter(v => v.active);
  const variante = varianteChoisie(actives, famille, lead.offer_variant_id);
  const peutAjouter = Boolean(!disabled && !impersonation && bareme && profile?.role === 'admin'
    && profile.workspace_id === lead.workspace_id);
  const modeleActuel = [lead.vehicle_make, lead.vehicle_model].filter(Boolean).join(' ');
  // La recherche reste locale tant qu'aucune ligne n'est choisie.
  const [recherche, setRecherche] = useState('');
  const [ouvert, setOuvert] = useState(false);
  const [surligne, setSurligne] = useState(-1);
  const [creation, setCreation] = useState<{ marque: string; modele: string } | null>(null);
  const resultats = rechercherModelesOffre(modeles, recherche);
  const choisir = ({ marque, modele }: Pick<ModeleOffre, 'marque' | 'modele'>) => {
    onUpdate({ vehicle_make: marque, vehicle_model: modele,
      ...(lead.offer_variant_id && (famille?.marque !== marque || famille?.modele !== modele) ? { offer_variant_id: null } : {}) });
    setOuvert(false);
    setSurligne(-1);
    setCreation(null);
  };
  const saisir = () => {
    const mots = recherche.trim().split(/\s+/).filter(Boolean);
    const tryMarque = [...new Set(modeles.map(m => m.marque))].sort((a, b) => b.length - a.length)
      .find(m => cleModele(recherche).startsWith(cleModele(m) + ' '));
    if (tryMarque) {
      setCreation({ marque: tryMarque, modele: mots.slice(tryMarque.split(/\s+/).length).join(' ') });
    } else {
      setCreation({ marque: mots.length > 1 ? mots[0] : '', modele: mots.length > 1 ? mots.slice(1).join(' ') : mots[0] ?? '' });
    }
    setOuvert(false);
  };
  const clavier = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && ouvert) {
      e.stopPropagation();
      setOuvert(false);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!ouvert) {
        setRecherche('');
        setOuvert(true);
      }
      if (resultats.length) setSurligne((i) => e.key === 'ArrowDown'
        ? (i + 1) % resultats.length : i <= 0 ? resultats.length - 1 : i - 1);
    } else if (e.key === 'Enter' && ouvert) {
      const propose = resultats[surligne] ?? (resultats.length === 1 ? resultats[0] : null);
      if (propose) {
        e.preventDefault();
        choisir(propose);
      }
    }
  };

  const saisieLibre = (libelle: string) => <div className="grid gap-2 sm:grid-cols-2">
    <div className="space-y-1">
      <Label htmlFor={`${id}-marque`}>Marque</Label>
      <Input id={`${id}-marque`} value={lead.vehicle_make ?? ''} disabled={disabled}
        onChange={e => onUpdate({ vehicle_make: e.target.value, ...(lead.offer_variant_id ? { offer_variant_id: null } : {}) })} />
    </div>
    <div className="space-y-1">
      <Label htmlFor={`${id}-modele`}>{libelle}</Label>
      <Input id={`${id}-modele`} value={lead.vehicle_model ?? ''} disabled={disabled}
        onChange={e => onUpdate({ vehicle_model: e.target.value, ...(lead.offer_variant_id ? { offer_variant_id: null } : {}) })} />
    </div>
  </div>;
  if (!modeles.length && !peutAjouter) return saisieLibre('Modèle du véhicule');
  const menu = ouvert && Boolean(cleModele(recherche));
  return <div className="space-y-1.5">
    <Label htmlFor={id}>Modèle du véhicule</Label>
    <div className="relative" onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOuvert(false);
    }}>
      <Search className="pointer-events-none absolute left-2.5 top-3 size-4 text-muted-foreground" aria-hidden />
      <Input id={id} role="combobox" aria-autocomplete="list" aria-expanded={menu}
        aria-controls={menu ? listeId : undefined} aria-activedescendant={menu && resultats[surligne] ? `${id}-option-${surligne}` : undefined}
        value={ouvert ? recherche : modeleActuel} placeholder="Ex. Peugeot 208" autoComplete="off"
        disabled={disabled} onFocus={() => { setRecherche(modeleActuel); setOuvert(true); }} onKeyDown={clavier}
        onChange={e => { setRecherche(e.target.value); setSurligne(-1); setOuvert(true); }} className="pl-8" />
      {menu && <div className="absolute inset-x-0 top-full z-30 mt-1 rounded-lg border border-border bg-popover shadow-lg">
        <ul id={listeId} role="listbox" aria-label="Véhicules du barème" className="max-h-56 overflow-y-auto p-1">
          {resultats.map((m, i) => <li key={JSON.stringify([m.marque, m.modele])} id={`${id}-option-${i}`}
            role="option" aria-selected={i === surligne} onMouseDown={e => e.preventDefault()} onClick={() => choisir(m)}
            className={cn('cursor-pointer rounded-md px-2.5 py-2 text-sm hover:bg-muted', i === surligne && 'bg-muted')}>
            {m.marque} {m.modele}
          </li>)}
        </ul>
        {resultats.length === 0 && <p role="status" className="px-3 pb-2 text-xs text-muted-foreground">Aucun véhicule correspondant.</p>}
        {peutAjouter && <div className="border-t border-border p-1">
          <Button type="button" variant="ghost" size="sm" onClick={saisir} className="justify-start">
            <Plus className="mr-1 size-4" aria-hidden /> Créer le véhicule et son offre
          </Button>
        </div>}
      </div>}
    </div>
    {actives.length > 0 && <div className="space-y-1">
      <Label htmlFor={id + '-variante'}>Génération et options du pare-brise</Label>
      <select id={id + '-variante'} disabled={disabled} value={variante?.id ?? ''}
        className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
        onChange={event => onUpdate({ offer_variant_id: event.target.value || null })}>
        <option value="">Non précisées · offre générale</option>
        {actives.map(v => <option key={v.id} value={v.id}>
          {v.generation}{v.options_vitrage ? ' · ' + v.options_vitrage : ' · toutes options'}
        </option>)}
      </select>
    </div>}
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground">Saisir marque ou modèle sans créer d’offre</summary>
      <div className="mt-2">{saisieLibre('Modèle saisi')}</div>
    </details>
    {peutAjouter && bareme && creation && <NouveauModeleDialog espace={lead.workspace_id} bareme={bareme}
      catalogue={modeles} initial={creation} onFermer={() => setCreation(null)} onChoisir={choisir} />}
  </div>;
}

function NouveauModeleDialog({ espace, bareme, catalogue, initial, onFermer, onChoisir }: {
  espace: string;
  bareme: BaremeOffres;
  catalogue: ModeleOffre[];
  initial: { marque: string; modele: string };
  onFermer: () => void;
  onChoisir: (m: ModeleOffre) => void;
}) {
  const id = useId();
  const client = useQueryClient();
  const [marque, setMarque] = useState(initial.marque);
  const [modele, setModele] = useState(initial.modele);
  const [offre, setOffre] = useState('');
  const [cout, setCout] = useState('');
  const [erreur, setErreur] = useState('');
  const mutation = useMutation({
    mutationFn: (saisie: ModeleOffre) => ajouterModeleOffre(espace, saisie),
    onSuccess: (ajoute) => {
      client.setQueriesData<{ bareme: BaremeOffres | null; modeles: ModeleOffre[] }>(
        { queryKey: cleCatalogueOffres(espace) }, ancien => ancien ? {
          ...ancien, modeles: [...ancien.modeles.filter(m => m.marque !== ajoute.marque || m.modele !== ajoute.modele), ajoute]
            .sort((a, b) => a.marque.localeCompare(b.marque, 'fr') || a.modele.localeCompare(b.modele, 'fr')),
        } : ancien,
      );
      void client.invalidateQueries({ queryKey: cleCatalogueOffres(espace) });
      onChoisir(ajoute);
      toast.success('Véhicule et offre ajoutés au barème. Enregistre la fiche pour conserver la sélection.');
    },
    onError: (e: Error) => setErreur(e.message),
  });
  const soumettre = (e: FormEvent) => {
    e.preventDefault();
    if (mutation.isPending) return;
    const marquePropre = marque.trim();
    const modelePropre = modele.trim();
    const montant = lireMontant(offre);
    const achat = lireMontant(cout);
    if (!cleModele(marquePropre) || !cleModele(modelePropre)) {
      setErreur('Renseigne la marque et le modèle.');
    } else if (existeModeleOffre(catalogue, marquePropre, modelePropre)) {
      setErreur('Ce modèle est déjà dans le barème. Sélectionne sa ligne.');
    } else if (montant === null || montant < bareme.offre_min || montant > bareme.plafond_superieur) {
      setErreur(`Renseigne une offre entre ${afficherEuros(bareme.offre_min)} et ${afficherEuros(bareme.plafond_superieur)}.`);
    } else if (cout.trim() && (achat === null || achat <= 0)) {
      setErreur('Le coût d’achat doit être positif, ou laissé vide.');
    } else {
      setErreur('');
      mutation.mutate({
        marque: marquePropre, modele: modelePropre, options_vitrage: '',
        reference_encaissee_ttc: null, reference_achat_ht: achat, plafond: montant, offre_indicative: montant,
      });
    }
  };
  return <Dialog open onOpenChange={open => { if (!open && !mutation.isPending) onFermer(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Créer le véhicule et son offre</DialogTitle>
        <DialogDescription>Le modèle est ajouté au barème de l’équipe. Le montant reste indicatif avant règlement.</DialogDescription>
      </DialogHeader>
      <form className="space-y-3" onSubmit={soumettre}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor={`${id}-marque`}>Marque</Label>
            <Input id={`${id}-marque`} maxLength={60} value={marque} disabled={mutation.isPending} onChange={e => setMarque(e.target.value)} />
          </div>
          <div className="space-y-1"><Label htmlFor={`${id}-modele`}>Modèle</Label>
            <Input id={`${id}-modele`} maxLength={100} value={modele} disabled={mutation.isPending} onChange={e => setModele(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1"><Label htmlFor={`${id}-offre`}>Offre maximale pour ce modèle (€)</Label>
          <Input id={`${id}-offre`} inputMode="decimal" value={offre} disabled={mutation.isPending} onChange={e => setOffre(e.target.value)} />
        </div>
        <div className="space-y-1"><Label htmlFor={`${id}-cout`}>Prix d’achat de référence HT (facultatif)</Label>
          <Input id={`${id}-cout`} inputMode="decimal" value={cout} disabled={mutation.isPending} onChange={e => setCout(e.target.value)} />
        </div>
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onFermer} disabled={mutation.isPending}>Annuler</Button>
          <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Ajout en cours…' : 'Ajouter au barème'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
