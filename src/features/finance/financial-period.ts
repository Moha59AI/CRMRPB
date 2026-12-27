// Calendar days for the financial dashboard are always Europe/Paris.
// A calendar date is represented at UTC midnight solely for day arithmetic.
export type FinancialPeriod = 'today' | 'yesterday' | 'week' | 'previous_week' | 'month' | 'previous_month' | '30d' | '90d' | 'quarter' | 'previous_quarter' | 'year' | 'previous_year' | 'all' | 'custom';
export type FinancialSelection = { period: Exclude<FinancialPeriod, 'custom'> } | { period: 'custom'; start: string; end: string };
export interface DateRange { start: Date | null; end: Date; previousStart: Date | null; previousEnd: Date | null }
export const periodLabels: Record<FinancialPeriod, string> = {
  today: "Aujourd’hui", yesterday: 'Hier', week: 'Cette semaine', previous_week: 'Semaine précédente',
  month: 'Ce mois-ci', previous_month: 'Mois précédent', '30d': '30 derniers jours', '90d': '90 derniers jours',
  quarter: 'Ce trimestre', previous_quarter: 'Trimestre précédent', year: 'Depuis janvier', previous_year: 'Année précédente',
  all: 'Toutes les données', custom: 'Période personnalisée',
};
const formatter = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayMillis = 86_400_000;

export function calendarKey(date: Date): string { return date.toISOString().slice(0, 10); }
export function parseCalendarKey(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || calendarKey(date) !== value ? null : date;
}
export function financialCalendarDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return parseCalendarKey(value);
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = formatter.formatToParts(date);
  return parseCalendarKey(`${parts.find(p => p.type === 'year')!.value}-${parts.find(p => p.type === 'month')!.value}-${parts.find(p => p.type === 'day')!.value}`);
}
export function shiftCalendarDays(date: Date, count: number): Date { return new Date(date.getTime() + count * dayMillis); }
export function calendarDaysBetween(start: Date, end: Date): number { return Math.round((end.getTime() - start.getTime()) / dayMillis); }
function day(y: number, m: number, d = 1): Date { return new Date(Date.UTC(y, m, d)); }
export function validCustomPeriod(start: string, end: string, today: string): boolean {
  return Boolean(parseCalendarKey(start) && parseCalendarKey(end) && start <= end && end <= today);
}
export function periodRange(selection: FinancialSelection, now = new Date()): DateRange {
  const today = financialCalendarDate(now)!;
  const y = today.getUTCFullYear(), m = today.getUTCMonth();
  let start: Date, end = today, previousStart: Date | null = null, previousEnd: Date | null = null;
  const monday = shiftCalendarDays(today, -((today.getUTCDay() + 6) % 7));
  const quarter = Math.floor(m / 3) * 3;
  switch (selection.period) {
    case 'all': return { start: null, end, previousStart: null, previousEnd: null };
    case 'today': start = today; break;
    case 'yesterday': start = end = shiftCalendarDays(today, -1); break;
    case 'week': start = monday; break;
    case 'previous_week': start = shiftCalendarDays(monday, -7); end = shiftCalendarDays(monday, -1); break;
    case 'month': start = day(y, m); break;
    case 'previous_month': start = day(y, m - 1); end = shiftCalendarDays(day(y, m), -1); break;
    case '30d': start = shiftCalendarDays(today, -29); break;
    case '90d': start = shiftCalendarDays(today, -89); break;
    case 'quarter': start = day(y, quarter); break;
    case 'previous_quarter': start = day(y, quarter - 3); end = shiftCalendarDays(day(y, quarter), -1); break;
    case 'year':
      start = day(y, 0); previousStart = day(y - 1, 0);
      // Same date last year, clamping leap day to February 28.
      previousEnd = day(y - 1, m, Math.min(today.getUTCDate(), day(y - 1, m + 1, 0).getUTCDate())); break;
    case 'previous_year': start = day(y - 1, 0); end = day(y, 0, 0); previousStart = day(y - 2, 0); previousEnd = day(y - 1, 0, 0); break;
    case 'custom':
      if (!validCustomPeriod(selection.start, selection.end, calendarKey(today))) throw new Error('Période personnalisée invalide');
      start = parseCalendarKey(selection.start)!; end = parseCalendarKey(selection.end)!; break;
  }
  if (!previousStart || !previousEnd) {
    previousEnd = shiftCalendarDays(start, -1);
    previousStart = shiftCalendarDays(previousEnd, -calendarDaysBetween(start, end));
  }
  return { start, end, previousStart, previousEnd };
}
export function inFinancialRange(value: string | null | undefined, start: Date | null, end: Date | null): boolean {
  const date = financialCalendarDate(value);
  return Boolean(date && (!start || date >= start) && (!end || date <= end));
}
export function displayCalendarDate(date: Date): string {
  return date.toLocaleDateString('fr-FR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
}
