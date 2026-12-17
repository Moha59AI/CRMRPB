import { useId, useState, type ReactNode } from 'react';
import { Gift } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/auth/auth-context';
import type { Lead } from '@/types';
import { afficherEuros, appliquerVariante, calculerOffreMax, lireMontant, OFFRES_DU_SITE, offreDuCatalogue, trouverModele, varianteChoisie, type EncaissementOffre } from './bareme';
import { rolesOffres, useCatalogueOffres, useEncaissementOffre } from './offres-service';
import { useVariantesOffre } from './variantes-service';

interface Props {
  lead: Lead;
  disabled?: boolean;
  complement: ReactNode;
}

export function OffreDossier({ lead, disabled, complement }: Props) {
  const { profile } = useAuth();
  const autorise = profile?.workspace_id === lead.workspace_id && rolesOffres.includes(profile.role);
  const catalogue = useCatalogueOffres(lead.workspace_id);
  const vitrageCompatible = lead.glass_type == null || lead.glass_type === 'pare_brise';
  const famille = trouverModele(catalogue.data?.modeles ?? [], lead.vehicle_make ?? '', lead.vehicle_model ?? '');
  const variantes = useVariantesOffre(lead.workspace_id, autorise && vitrageCompatible && lead.offer_variant_id ? famille : null);
  const variante = varianteChoisie(variantes.data ?? [], famille, lead.offer_variant_id);
  const modele = famille && variante ? appliquerVariante(famille, variante) : famille;
  const factures = useEncaissementOffre(lead.workspace_id, lead.id, autorise && vitrageCompatible && Boolean(catalogue.data?.bareme && modele));
  const bareme = catalogue.data?.bareme;
  const message = catalogue.isError ? 'Barème des offres indisponible.'
    : catalogue.isPending ? 'Chargement du barème des offres…'
    : !bareme ? null
    : !vitrageCompatible ? 'Barème réservé au remplacement de pare-brise.'
    : modele && lead.offer_variant_id && variantes.isPending ? 'Chargement de l’offre de la variante…'
    : !modele ? 'Sélectionne un modèle du barème dans « Véhicule et assurance » pour afficher le plafond.'
    : null;

  return <section className="space-y-3 rounded-xl border border-primary/20 bg-card p-3 sm:p-4" aria-label="Offre commerciale">
    <h2 className="flex items-center gap-2 text-sm font-semibold"><Gift className="h-4 w-4 text-primary" aria-hidden /> Offre commerciale</h2>
    {autorise && message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
    {autorise && !message && modele && bareme && vitrageCompatible && (variante
      ? <p className="text-xs font-medium">Variante : {variante.generation}{variante.options_vitrage ? ' · ' + variante.options_vitrage : ''}</p>
      : lead.offer_variant_id ? <p className="text-xs text-muted-foreground">Variante non disponible : offre générale du modèle.</p> : null)}
    {autorise && !message && modele && bareme && vitrageCompatible && (
      <CalculDossier key={JSON.stringify([lead.id, modele.marque, modele.modele, variante?.id])}
        modele={modele} bareme={bareme} pointage={factures.data ?? { statut: 'a_verifier' }}
        indisponible={factures.isError || !lead.affaire_id} chargement={factures.isPending}
        vitrageConfirme={lead.glass_type === 'pare_brise'} disabled={disabled} />
    )}
    {complement}
    {autorise && bareme && <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">Choix proposés sur le site</summary>
      <ul className="ml-4 mt-1 list-disc">{OFFRES_DU_SITE.map(offre => <li key={offre}>{offre}</li>)}</ul>
      <p className="mt-1">Le plafond est un budget interne, pas une promesse client. Les cadeaux, l’offre duo et la franchise restent à valider.</p>
    </details>}
  </section>;
}

function CalculDossier({ modele, bareme, pointage, indisponible, chargement, vitrageConfirme, disabled }: {
  modele: NonNullable<ReturnType<typeof trouverModele>>;
  bareme: Parameters<typeof calculerOffreMax>[0];
  pointage: EncaissementOffre;
  indisponible: boolean;
  chargement: boolean;
  vitrageConfirme: boolean;
  disabled?: boolean;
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
  const offreCatalogue = offreDuCatalogue(modele, bareme);
  // Affiche le réglage de l’admin comme repère, sans le confondre avec un paiement vérifié.
  const montantCatalogue = !confirme && offreCatalogue?.origine === 'manuelle' ? offreCatalogue.montant : null;
  const afficherCalcul = (montantCatalogue === null || coutSaisi !== null) && resultat.statut === 'calcule';
  const attente = chargement ? 'Vérification du règlement…'
    : indisponible || pointage.statut === 'a_verifier' ? 'Règlement à vérifier'
    : pointage.statut === 'en_attente' ? 'Attendre le règlement complet'
    : ttc === null ? 'Pas d’encaissement vérifié pour ce modèle'
    : 'Coût du pare-brise à renseigner';
  return <div className="space-y-2">
    {modele.options_vitrage && <p className="text-xs text-muted-foreground">Options observées : {modele.options_vitrage}. Vérifier la version.</p>}
    <div className="space-y-1 rounded-lg bg-primary/10 p-3" aria-live="polite">
      {afficherCalcul && resultat.statut === 'calcule' ? <>
        <p className="text-xs font-medium text-muted-foreground">{repere ? 'Plafond indicatif' : 'Offre maximale'}</p>
        <p className="text-3xl font-semibold leading-none tabular-nums text-foreground">{afficherEuros(resultat.montant)}</p>
        {montantCatalogue !== null && <p className="text-xs text-muted-foreground">Offre indicative du modèle : {afficherEuros(montantCatalogue)}</p>}
      </> : montantCatalogue !== null ? <>
        <p className="text-xs font-medium text-muted-foreground">Offre indicative du modèle</p>
        <p className="text-3xl font-semibold leading-none tabular-nums text-foreground">{afficherEuros(montantCatalogue)}</p>
        <p className="text-xs text-muted-foreground">Repère fixé dans le catalogue. Le plafond réel reste à confirmer après règlement complet.</p>
        {!historique && <p className="text-xs text-muted-foreground">{attente}</p>}
      </> : <p className="text-sm font-semibold">{attente}</p>}
      {afficherCalcul && resultat.statut === 'calcule' && resultat.margeInsuffisante && (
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
      <Input id={id} inputMode="decimal" disabled={disabled} value={cout} onChange={e => setCout(e.target.value)}
        placeholder={modele.reference_achat_ht ? `Repère : ${afficherEuros(modele.reference_achat_ht)}` : 'Ex. 130,50'} />
      <p className="text-xs text-muted-foreground">Pour ce calcul uniquement. L’offre enregistrée sur la fiche ne change pas.</p>
    </div>}
  </div>;
}
