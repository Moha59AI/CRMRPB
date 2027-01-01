// Source Tiime distincte des achats fournisseurs et de la facturation CRM.
// Les montants bancaires sont des mouvements réels, pas du chiffre d'affaires.
export type ChargeBasis = 'HT' | 'TTC' | 'net' | 'unknown';
export interface TiimeFinancePeriod {
  period_start: string;
  period_end: string;
  imported_at: string;
  bank_received_ttc: number | null;
  bank_paid_ttc: number | null;
  bank_internal_received_ttc: number | null;
  bank_internal_paid_ttc: number | null;
  bank_receipts_verified: boolean;
  bank_outflows_verified: boolean;
  charge_breakdown: unknown;
  charges_complete: boolean;
}

interface ChargeRow {
  category: string;
  basis: ChargeBasis;
  amount: number;
}

function money(value: unknown): number | null {
  if ((typeof value !== 'number' && typeof value !== 'string') || value === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : null;
}
function sumKnown(values: Array<number | null>): number | null {
  return values.length && values.every(value => value !== null)
    ? Math.round(values.reduce<number>((sum, value) => sum + (value ?? 0), 0) * 100) / 100
    : null;
}

function normalizedCharges(value: unknown): ChargeRow[] {
  if (!value || Array.isArray(value) || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([category, row]) => {
    if (!row || Array.isArray(row) || typeof row !== 'object') return [];
    const amount = money((row as { amount?: unknown }).amount);
    const basis = (row as { basis?: unknown }).basis;
    if (amount === null || !['HT', 'TTC', 'net', 'unknown'].includes(String(basis))) return [];
    return [{ category, basis: basis as ChargeBasis, amount }];
  });
}

function nextCalendarDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Un relevé agrégé ne peut pas être proratisé sur une fraction de sa période.
 * Afficher les périodes entièrement incluses, signaler tout trou de couverture.
 * Ne jamais transformer une valeur manquante en zéro.
 */
export function summarizeTiime(periods: TiimeFinancePeriod[], start: string | null, end: string) {
  const overlapping = periods.filter(p => p.period_start <= end && (!start || p.period_end >= start));
  const contained = overlapping
    .filter(p => (!start || p.period_start >= start) && p.period_end <= end)
    .sort((a, b) => a.period_start.localeCompare(b.period_start));
  // Défense supplémentaire : en cas d'import de périodes dupliquées, ne rien
  // additionner. La base empêche aussi plusieurs relevés pour un même mois.
  const overlaps = contained.some((p, index) => index > 0 && p.period_start <= contained[index - 1].period_end);
  const rows = overlaps ? [] : contained;
  const fullRange = Boolean(start && rows.length &&
    rows[0].period_start === start && rows[rows.length - 1].period_end === end &&
    rows.every((p, index) => index === 0 || p.period_start === nextCalendarDay(rows[index - 1].period_end)));
  const received = sumKnown(rows.map(p => p.bank_receipts_verified ? money(p.bank_received_ttc) : null));
  const paid = sumKnown(rows.map(p => p.bank_outflows_verified ? money(p.bank_paid_ttc) : null));
  const internalReceived = sumKnown(rows.map(p => p.bank_receipts_verified ? money(p.bank_internal_received_ttc) : null));
  const internalPaid = sumKnown(rows.map(p => p.bank_outflows_verified ? money(p.bank_internal_paid_ttc) : null));
  const chargesMap = new Map<string, ChargeRow>();
  for (const period of rows) {
    for (const charge of normalizedCharges(period.charge_breakdown)) {
      // Ne pas additionner une charge HT à une dépense TTC ou au salaire net.
      const key = JSON.stringify([charge.category, charge.basis]);
      const previous = chargesMap.get(key);
      chargesMap.set(key, { ...charge, amount: Math.round(((previous?.amount ?? 0) + charge.amount) * 100) / 100 });
    }
  }
  return {
    rows,
    fullRange,
    overlappingCount: overlapping.length,
    partialExcludedCount: overlapping.length - contained.length,
    overlaps,
    received,
    paid,
    net: received !== null && paid !== null ? Math.round((received - paid) * 100) / 100 : null,
    internalReceived,
    internalPaid,
    chargeRows: [...chargesMap.values()].sort((a, b) => a.category.localeCompare(b.category, 'fr')),
    chargesComplete: fullRange && rows.every(p => p.charges_complete),
  };
}
