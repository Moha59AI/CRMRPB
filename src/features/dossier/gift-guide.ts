export interface GiftRules {
  minimumReste: number;
  minimumOffre: number;
  offreHaute: number;
  debutVariable: number;
  debutFixe: number;
  plafondVariable: number;
  pas: number;
}

export interface GiftVariant {
  libelle: string;
  achatHt: number | null;
  encaisseTtc: number | null;
  dossiersPayes: number;
}

export interface GiftGuide {
  rules: GiftRules;
  variants: GiftVariant[];
}

// Montants du dossier en centimes. Une saisie incomplète reste inconnue.
export function centimes(saisie: string): number | null {
  const valeur = saisie.trim().replace(',', '.');
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(valeur)) return null;
  return Math.round(Number(valeur) * 100);
}

export function lireGuide(value: unknown): GiftGuide {
  const guide = value as Partial<GiftGuide> | null;
  const r = guide?.rules;
  const montant = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0.01;
  if (!r || ![r.minimumReste, r.minimumOffre, r.offreHaute, r.debutVariable,
    r.debutFixe, r.plafondVariable, r.pas].every(montant)
    || r.minimumOffre > r.plafondVariable || r.plafondVariable > r.offreHaute
    || r.debutVariable >= r.debutFixe || !Array.isArray(guide.variants)
    || !guide.variants.every(v => v && typeof v.libelle === 'string'
      && (v.achatHt === null || montant(v.achatHt))
      && (v.encaisseTtc === null || montant(v.encaisseTtc)) && Number.isInteger(v.dossiersPayes))) {
    throw new Error('Le barème de cet espace est incomplet.');
  }
  return { rules: r, variants: guide.variants };
}

interface Montants {
  facture: number | null;
  assurance: number | null;
  franchise: number | null;
  achat: number | null;
}

type Proposition = { message: string } | { offre: number; reste: number; franchise: number };

export function calculerBudgetCadeau(r: GiftRules, montants: Montants): Proposition {
  const { facture, assurance, franchise, achat } = montants;
  if (facture === null || facture <= 0 || assurance === null || assurance <= 0
    || franchise === null || franchise < 0 || achat === null || achat <= 0) {
    return { message: 'Complétez les quatre montants confirmés. Indiquez 0 si la franchise est nulle.' };
  }
  if (assurance + franchise > facture) {
    return { message: 'La prise en charge et la franchise dépassent la facture TTC.' };
  }
  const apresVitrage = Math.round((assurance + franchise) * 100 / 120) - achat;
  const disponible = apresVitrage - Math.round(r.minimumReste * 100);
  const minimum = Math.round(r.minimumOffre * 100);
  const pas = Math.round(r.pas * 100);
  let offre = minimum;
  if (facture >= Math.round(r.debutFixe * 100)) {
    offre = Math.round(r.offreHaute * 100);
  } else if (facture >= Math.round(r.debutVariable * 100)) {
    const plafond = Math.min(disponible, Math.round(r.plafondVariable * 100));
    offre = minimum + pas * Math.floor((plafond - minimum) / pas);
  }
  if (offre < minimum || offre > disponible) {
    return { message: 'À valider avec le responsable. Le cadeau du barème laisserait trop peu après le vitrage.' };
  }
  return { offre, franchise, reste: apresVitrage - offre };
}
