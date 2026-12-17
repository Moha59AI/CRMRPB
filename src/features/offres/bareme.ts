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
  offre_indicative?: number | null;
}

export interface VarianteOffre {
  id: string;
  marque: string;
  modele: string;
  generation: string;
  options_vitrage: string;
  montant: number | null;
  reference_achat_ht: number | null;
  active: boolean;
}

export function varianteChoisie(variantes: VarianteOffre[], modele: ModeleOffre | null, id?: string | null) {
  return variantes.find(v => id && v.id === id && v.active && v.montant !== null && v.marque === modele?.marque && v.modele === modele?.modele) ?? null;
}

export function appliquerVariante(modele: ModeleOffre, variante: VarianteOffre): ModeleOffre {
  if (!variante.active || variante.montant === null) return modele;
  return {
    ...modele,
    options_vitrage: variante.options_vitrage,
    offre_indicative: variante.montant,
    plafond: variante.montant,
    reference_achat_ht: variante.reference_achat_ht ?? modele.reference_achat_ht,
  };
}

export type EncaissementOffre =
  | { statut: 'absent' | 'en_attente' | 'a_verifier' }
  | { statut: 'solde'; ttc: number; tva: number };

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

// Aide à la recherche, jamais utilisée pour déterminer l'identité d'un véhicule.
export function rechercherModelesOffre(catalogue: ModeleOffre[], recherche: string, limite = 8): ModeleOffre[] {
  const mots = cleModele(recherche).split(' ').filter(Boolean);
  if (!mots.length) return [];
  const normalises = mots.map(mot => mot === 'vw' ? 'volkswagen' : mot);
  const hits = catalogue.flatMap(modele => {
    const nom = cleModele(modele.modele);
    const titre = [cleMarque(modele.marque), nom].join(' ');
    const tokens = titre.split(' ');
    if (!normalises.every(m => tokens.some(token => token.startsWith(m)))) return [];
    const demande = normalises.join(' ');
    const score = titre === demande ? 0 : nom === demande ? 1 : titre.startsWith(demande) ? 2 : 3;
    return [{ modele, score }];
  });
  return hits.sort((a, b) => a.score - b.score).slice(0, limite).map(hit => hit.modele);
}

export function existeModeleOffre(catalogue: ModeleOffre[], marque: string, modele: string): boolean {
  const normaliserModele = (nom: string) => {
    const nomNormalise = cleModele(nom);
    const prefixe = cleMarque(marque) + ' ';
    return nomNormalise.startsWith(prefixe) ? nomNormalise.slice(prefixe.length) : nomNormalise;
  };
  return catalogue.some(m => cleMarque(m.marque) === cleMarque(marque)
    && normaliserModele(m.modele) === normaliserModele(modele));
}

export function offreIndicativeAvantReglement(model: ModeleOffre, bareme: BaremeOffres, encaissement: EncaissementOffre) {
  const montant = model.offre_indicative;
  if (encaissement.statut !== 'absent' || !baremeValide(bareme) || typeof montant !== 'number'
    || !Number.isFinite(montant) || montant <= 0) return null;
  return Math.max(bareme.offre_min, Math.min(montant, bareme.plafond_superieur, model.plafond ?? Infinity));
}

// Repère partagé entre le catalogue admin et la fiche avant un règlement confirmé.
export function offreDuCatalogue(modele: ModeleOffre, bareme: BaremeOffres) {
  const fixee = offreIndicativeAvantReglement(modele, bareme, { statut: 'absent' });
  if (fixee !== null) return { montant: fixee, origine: 'manuelle' } as const;
  const estimation = calculerOffreMax(bareme, modele.reference_encaissee_ttc, modele.reference_achat_ht, 20, modele.plafond);
  return estimation.statut === 'calcule' ? { montant: estimation.montant, origine: 'calculee' } as const : null;
}

export function lireEncaissement(value: unknown): EncaissementOffre {
  const lu = value as { statut?: unknown; ttc?: unknown; tva?: unknown } | null;
  if (lu?.statut === 'solde' && typeof lu.ttc === 'number' && Number.isFinite(lu.ttc) && lu.ttc > 0
    && typeof lu.tva === 'number' && Number.isFinite(lu.tva) && lu.tva >= 0 && lu.tva <= 100) {
    return { statut: 'solde', ttc: lu.ttc, tva: lu.tva };
  }
  if (lu?.statut === 'absent' || lu?.statut === 'en_attente') return { statut: lu.statut };
  return { statut: 'a_verifier' };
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
  if (!Number.isFinite(limite) || pas < 1) return { statut: 'incomplet' } as const;
  return {
    statut: 'calcule',
    montant: (min + Math.max(0, Math.floor((limite - min) / pas)) * pas) / 100,
    margeInsuffisante: disponible < min,
  } as const;
}

export const OFFRES_DU_SITE = [
  'Virement bancaire', 'iPhone 14', 'Trottinette électrique', 'PS5 Édition Digitale (offre duo)', 'Franchise offerte',
] as const;
