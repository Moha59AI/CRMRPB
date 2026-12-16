export interface BaremeOffres {
  reste_min_ht: number;
  offre_min: number;
  seuil_intermediaire_ttc: number;
  plafond_intermediaire: number;
  seuil_superieur_ttc: number;
  plafond_superieur: number;
  pas: number;
}

export const BAREME_VIDE: BaremeOffres = {
  reste_min_ht: 0, offre_min: 0, seuil_intermediaire_ttc: 0,
  plafond_intermediaire: 0, seuil_superieur_ttc: 0, plafond_superieur: 0, pas: 0,
};

export interface ModeleOffre {
  marque: string;
  modele: string;
  options_vitrage: string;
  reference_encaissee_ttc: number | null;
  reference_achat_ht: number | null;
  plafond: number | null;
}

export interface FactureOffre {
  status: string;
  amount_paid: number | null;
  amount_ttc: number | null;
  remaining_amount: number | null;
  payment_data_complete: boolean | null;
  credit_data_complete: boolean | null;
  tva_rate: number | null;
}

export const afficherEuros = (valeur: number) => new Intl.NumberFormat('fr-FR', {
  style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2,
}).format(valeur);

export function lireMontant(saisie: string): number | null {
  const nombre = saisie.trim().replace(',', '.');
  return /^\d{1,5}(\.\d{1,2})?$/.test(nombre) ? Number(nombre) : null;
}

export function baremeValide(r: BaremeOffres): boolean {
  return Object.values(r).every(n => Number.isFinite(n) && n > 0 && n <= 99999)
    && r.seuil_intermediaire_ttc < r.seuil_superieur_ttc
    && r.offre_min <= r.plafond_intermediaire && r.plafond_intermediaire <= r.plafond_superieur;
}

export function cleModele(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function cleMarque(s: string) {
  const cle = cleModele(s);
  if (cle === 'vw') return 'volkswagen';
  if (cle === 'mercedes benz') return 'mercedes';
  return cle;
}

export function trouverModele(catalogue: ModeleOffre[], marque: string, modele: string): ModeleOffre | null {
  if (!marque.trim() || !modele.trim()) return null;
  const marqueCle = cleMarque(marque);
  const modeleCle = cleModele(modele);
  const sansMarque = modeleCle.startsWith(marqueCle + ' ') ? modeleCle.slice(marqueCle.length + 1) : modeleCle;
  const exacts = catalogue.filter(ligne => cleMarque(ligne.marque) === marqueCle
    && (cleModele(ligne.modele) === modeleCle || cleModele(ligne.modele) === sansMarque));
  return exacts.length === 1 ? exacts[0] : null;
}

export function lireEncaissement(factures: FactureOffre[]) {
  // Pas d'addition de factures potentiellement doublonnées ni de rapprochement par nom.
  const actives = factures.filter(f => f.status !== 'cancelled' && f.status !== 'draft');
  if (actives.length === 0) return { statut: 'absent' } as const;
  if (actives.length !== 1) return { statut: 'a_verifier' } as const;
  const f = actives[0];
  if (f.payment_data_complete !== true || f.credit_data_complete !== true
    || f.amount_paid === null || !Number.isFinite(f.amount_paid)
    || f.amount_ttc === null || !Number.isFinite(f.amount_ttc)
    || f.remaining_amount === null || !Number.isFinite(f.remaining_amount)
    || f.tva_rate === null || !Number.isFinite(f.tva_rate) || f.tva_rate < 0 || f.tva_rate > 100
    || f.amount_paid > f.amount_ttc + 0.001 || f.amount_paid < 0 || f.remaining_amount < -0.001) {
    return { statut: 'a_verifier' } as const;
  }
  if (f.status !== 'paid' || f.amount_paid <= 0 || f.remaining_amount > 0.01) return { statut: 'en_attente' } as const;
  return { statut: 'solde', ttc: f.amount_paid, tva: f.tva_rate } as const;
}

export function calculerOffreMax(
  r: BaremeOffres, encaisseTtc: number | null, achatHt: number | null, tva: number,
  plafondModele: number | null,
) {
  if (encaisseTtc === null || achatHt === null || !Number.isFinite(encaisseTtc) || !Number.isFinite(achatHt)
    || encaisseTtc <= 0 || achatHt <= 0 || !Number.isFinite(tva) || tva < 0 || tva > 100 || !baremeValide(r)) {
    return { statut: 'incomplet' } as const;
  }
  const cent = (n: number) => Math.round(n * 100);
  const min = cent(r.offre_min);
  const encaisse = cent(encaisseTtc);
  const plafondPalier = encaisse >= cent(r.seuil_superieur_ttc) ? r.plafond_superieur
    : encaisse >= cent(r.seuil_intermediaire_ttc) ? r.plafond_intermediaire : r.offre_min;
  const disponible = Math.round(encaisse * 100 / (100 + tva)) - cent(achatHt) - cent(r.reste_min_ht);
  const limite = Math.min(disponible, cent(plafondPalier), plafondModele === null ? Infinity : cent(plafondModele));
  const pas = cent(r.pas);
  if (!Number.isFinite(limite) || limite < min || pas < 1) return { statut: 'a_valider' } as const;
  return { statut: 'calcule', montant: (min + Math.floor((limite - min) / pas) * pas) / 100 } as const;
}

export const OFFRES_DU_SITE = [
  'Virement bancaire', 'iPhone 14', 'Trottinette électrique', 'PS5 Édition Digitale (offre duo)', 'Franchise offerte',
] as const;
