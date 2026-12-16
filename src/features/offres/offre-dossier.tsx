import { useId, useState } from 'react';
import { Gift } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/auth/auth-context';
import type { Lead } from '@/types';
import { afficherEuros, calculerOffreMax, lireMontant, OFFRES_DU_SITE, trouverModele, type EncaissementOffre } from './bareme';
import { rolesOffres, useCatalogueOffres, useEncaissementOffre } from './offres-service';

interface Props {
  lead: Lead;
  disabled?: boolean;
  onUpdate: (updates: Partial<Lead>) => void;
}

export function OffreDossier({ lead, disabled, onUpdate }: Props) {
  const { profile } = useAuth();
  const id = useId();
  const autorise = profile?.workspace_id === lead.workspace_id && rolesOffres.includes(profile.role);
  const catalogue = useCatalogueOffres(lead.workspace_id);
  const vitrageCompatible = lead.glass_type == null || lead.glass_type === 'pare_brise';
  const modele = trouverModele(catalogue.data?.modeles ?? [], lead.vehicle_make ?? '', lead.vehicle_model ?? '');
  const factures = useEncaissementOffre(lead.workspace_id, lead.id, autorise && vitrageCompatible && Boolean(catalogue.data?.bareme && modele));
  if (!autorise) return null;
  if (catalogue.isError) return <p role="status" className="text-xs text-muted-foreground">Barème des offres indisponible.</p>;
  if (catalogue.isPending) return <p role="status" className="text-xs text-muted-foreground">Chargement du barème des offres…</p>;
  if (!catalogue.data?.bareme) return null;
  if (!vitrageCompatible) return <p className="text-xs text-muted-foreground">Barème réservé au remplacement de pare-brise.</p>;

  return <section className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3" aria-label="Offre commerciale">
    <div className="flex items-center gap-2 text-sm font-semibold"><Gift className="h-4 w-4 text-primary" /> Offre commerciale</div>
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">Modèle du barème</Label>
      <select id={id} disabled={disabled} value={modele ? JSON.stringify([modele.marque, modele.modele]) : ''}
        className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
        onChange={e => {
          const choix = catalogue.data?.modeles.find(m => JSON.stringify([m.marque, m.modele]) === e.target.value);
          if (choix) onUpdate({ vehicle_make: choix.marque, vehicle_model: choix.modele });
        }}>
        <option value="" disabled>Choisir la marque et le modèle</option>
        {catalogue.data.modeles.map(m => <option key={JSON.stringify([m.marque, m.modele])} value={JSON.stringify([m.marque, m.modele])}>{m.marque} {m.modele}</option>)}
      </select>
    </div>
    {!modele ? <p className="text-xs text-muted-foreground">Aucun plafond sans modèle identifié dans le barème.</p>
      : <CalculDossier key={JSON.stringify([lead.id, modele.marque, modele.modele])}
          modele={modele} bareme={catalogue.data.bareme} pointage={factures.data ?? { statut: 'a_verifier' }}
          indisponible={factures.isError || !lead.affaire_id} chargement={factures.isPending}
          vitrageConfirme={lead.glass_type === 'pare_brise'} />}
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">Choix proposés sur le site</summary>
      <ul className="ml-4 mt-1 list-disc">{OFFRES_DU_SITE.map(offre => <li key={offre}>{offre}</li>)}</ul>
      <p className="mt-1">Le plafond est un budget interne, pas une promesse client. Les cadeaux, l’offre duo et la franchise restent à valider.</p>
    </details>
  </section>;
}

function CalculDossier({ modele, bareme, pointage, indisponible, chargement, vitrageConfirme }: {
  modele: NonNullable<ReturnType<typeof trouverModele>>;
  bareme: Parameters<typeof calculerOffreMax>[0];
  pointage: EncaissementOffre;
  indisponible: boolean;
  chargement: boolean;
  vitrageConfirme: boolean;
}) {
  const id = useId();
  const [cout, setCout] = useState('');
  const confirme = pointage.statut === 'solde' && !indisponible && !chargement;
  const historique = pointage.statut === 'absent' && !indisponible && !chargement;
  const ttc = confirme ? pointage.ttc : historique ? modele.reference_encaissee_ttc : null;
  const coutSaisi = lireMontant(cout);
  const achat = cout.trim() ? coutSaisi : modele.reference_achat_ht;
  const resultat = calculerOffreMax(bareme, ttc, achat, confirme ? pointage.tva : 20, modele.plafond);
  const repere = !confirme || coutSaisi === null || !vitrageConfirme;
  const attente = chargement ? 'Vérification du règlement…'
    : indisponible || pointage.statut === 'a_verifier' ? 'Règlement à vérifier'
    : pointage.statut === 'en_attente' ? 'Attendre le règlement complet'
    : ttc === null ? 'Pas d’encaissement vérifié pour ce modèle'
    : 'Coût du pare-brise à renseigner';
  return <div className="space-y-2">
    {modele.options_vitrage && <p className="text-xs text-muted-foreground">Options observées : {modele.options_vitrage}. Vérifier la version.</p>}
    <div aria-live="polite">
      <p className="text-base font-semibold tabular-nums">
        {resultat.statut === 'calcule' ? `${repere ? 'Plafond indicatif' : 'Offre maximale'} : ${afficherEuros(resultat.montant)}`
          : attente}
      </p>
      {resultat.statut === 'calcule' && resultat.margeInsuffisante && (
        <p className="text-xs font-medium text-due">Marge sous l’objectif : le minimum s’applique.</p>
      )}
      {ttc !== null && <p className="text-xs text-muted-foreground">
        {confirme ? 'Encaissé enregistré dans Onify' : 'Repère historique des dossiers soldés'} : {afficherEuros(ttc)} TTC
        {achat !== null ? ` · Achat vitrage ${coutSaisi !== null ? 'saisi' : 'de référence'} : ${afficherEuros(achat)} HT` : ''}
      </p>}
      {historique && ttc !== null && <p className="text-xs text-muted-foreground">À confirmer après encaissement de ce dossier. Ne pas promettre ce montant.</p>}
    </div>
    {ttc !== null && <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">Prix d’achat réel HT (facultatif pour estimer)</Label>
      <Input id={id} inputMode="decimal" value={cout} onChange={e => setCout(e.target.value)}
        placeholder={modele.reference_achat_ht ? `Repère : ${afficherEuros(modele.reference_achat_ht)}` : 'Ex. 130,50'} />
      <p className="text-xs text-muted-foreground">Pour ce calcul uniquement. L’offre enregistrée sur la fiche ne change pas.</p>
    </div>}
  </div>;
}
