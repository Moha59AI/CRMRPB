export type UniteFranchise = 'euro' | 'percent';

const MAX_EUROS = 99_999_999.99;

/** undefined = saisie invalide, null = montant non connu, 0 = aucune franchise. */
export function lireFranchise(saisie: string, unite: UniteFranchise): number | null | undefined {
  const texte = saisie.trim().replace(',', '.');
  if (texte === '') return null;
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(texte)) return undefined;
  const valeur = Number(texte);
  return valeur <= (unite === 'percent' ? 100 : MAX_EUROS) ? valeur : undefined;
}

export function franchiseValide(valeur: number, unite: UniteFranchise): boolean {
  return Number.isFinite(valeur) && valeur >= 0
    && valeur <= (unite === 'percent' ? 100 : MAX_EUROS)
    && Math.abs(valeur * 100 - Math.round(valeur * 100)) < 0.00001;
}

/** Never invent a payable euro amount from a percentage without an explicit TTC base.
 * The return is an estimate; contractual min/max and exceptions are not inferred.
 * Both the explicit base and the result are in cents. */
export function franchiseEnCentimes(
  valeur: number | null, unite: UniteFranchise | null, baseTtc: number | null = null,
): number | null {
  if (valeur == null || unite == null || !franchiseValide(valeur, unite)) return null;
  if (unite !== 'percent') return Math.round(valeur * 100);
  if (baseTtc == null || !Number.isSafeInteger(baseTtc) || baseTtc <= 0 || baseTtc > MAX_EUROS * 100) return null;
  return Math.round(baseTtc * Math.round(valeur * 100) / 10_000);
}
