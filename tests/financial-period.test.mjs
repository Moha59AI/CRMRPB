import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const src = readFileSync('src/features/finance/financial-period.ts', 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { periodRange, calendarKey, financialCalendarDate, inFinancialRange, validCustomPeriod, calendarDaysBetween } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
const now = new Date('2026-12-27T20:45:00Z');
const keys = r => [r.start, r.end, r.previousStart, r.previousEnd].map(x => x ? calendarKey(x) : null);
test('les raccourcis de période respectent le calendrier français', () => {
  assert.deepEqual(keys(periodRange({period:'today'}, now)), ['2026-12-27','2026-12-27','2026-12-26','2026-12-26']);
  assert.deepEqual(keys(periodRange({period:'week'}, now)), ['2026-12-21','2026-12-27','2026-12-14','2026-12-20']);
  assert.deepEqual(keys(periodRange({period:'previous_week'}, now)), ['2026-12-14','2026-12-20','2026-12-07','2026-12-13']);
  assert.deepEqual(keys(periodRange({period:'month'}, now)), ['2026-12-01','2026-12-27','2026-11-04','2026-11-30']);
  assert.deepEqual(keys(periodRange({period:'previous_month'}, now)).slice(0,2), ['2026-11-01','2026-11-30']);
  assert.deepEqual(keys(periodRange({period:'quarter'}, now)).slice(0,2), ['2026-10-01','2026-12-27']);
  assert.deepEqual(keys(periodRange({period:'previous_quarter'}, now)).slice(0,2), ['2026-07-01','2026-09-30']);
  assert.deepEqual(keys(periodRange({period:'year'}, now)), ['2026-01-01','2026-12-27','2025-01-01','2025-12-27']);
  assert.deepEqual(keys(periodRange({period:'previous_year'}, now)), ['2025-01-01','2025-12-31','2024-01-01','2024-12-31']);
  assert.deepEqual(keys(periodRange({period:'all'}, now)), [null,'2026-12-27',null,null]);
  for(const p of ['30d','90d']) {const r=periodRange({period:p},now);assert.equal(calendarDaysBetween(r.start,r.end)+1,p==='30d'?30:90);}
});
test('dates personnalisées inclusives, comparaison sans chevauchement', () => {
  const r=periodRange({period:'custom', start:'2026-12-01', end:'2026-12-05'}, now);
  assert.deepEqual(keys(r), ['2026-12-01','2026-12-05','2026-11-26','2026-11-30']);
  assert.equal(inFinancialRange('2026-11-30T23:00:00Z',r.start,r.end),true);
  assert.equal(inFinancialRange('2026-12-05T22:59:59Z',r.start,r.end),true);
  assert.equal(inFinancialRange('2026-12-05T23:00:00Z',r.start,r.end),false);
  assert.equal(inFinancialRange('2026-11-30T22:59:59Z',r.start,r.end),false);
  assert.equal(inFinancialRange('2026-12-05',r.start,r.end),true);
});
test('les passages heure été/hiver et minuit ne déplacent pas les dates', () => {
  assert.equal(calendarKey(financialCalendarDate('2026-03-28T23:00:00Z')), '2026-03-29');
  assert.equal(calendarKey(financialCalendarDate('2026-03-29T22:00:00Z')), '2026-03-30');
  assert.equal(calendarKey(financialCalendarDate('2026-10-25T22:59:59Z')), '2026-10-25');
  assert.equal(calendarKey(financialCalendarDate('2026-10-25T23:00:00Z')), '2026-10-26');
  const r=periodRange({period:'custom',start:'2026-03-28',end:'2026-03-30'},now);
  assert.equal(calendarDaysBetween(r.start,r.end),2);
});
test('bornes invalides, dates futures et 29 février',()=>{
  assert.ok(!validCustomPeriod('2026-02-30','2026-03-01','2026-12-27'));
  assert.ok(!validCustomPeriod('2026-12-20','2026-12-10','2026-12-27'));
  assert.ok(!validCustomPeriod('2026-12-20','2026-12-28','2026-12-27'));
  assert.ok(validCustomPeriod('2026-12-27','2026-12-27','2026-12-27'));
  assert.deepEqual(keys(periodRange({period:'year'},new Date('2024-02-29T12:00:00Z'))),['2024-01-01','2024-02-29','2023-01-01','2023-02-28']);
});

test('navigation calendaire: plusieurs mois complets et retour au mois courant', async () => {
  const { navigateFinancialPeriod, financialPeriodTitle } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
  let p = { period: 'month' };
  p = navigateFinancialPeriod(p, 'month', -1, now);
  assert.deepEqual(keys(periodRange(p, now)).slice(0, 2), ['2026-11-01','2026-11-30']);
  assert.equal(financialPeriodTitle(p, 'month', now), 'Novembre 2026');
  p = navigateFinancialPeriod(p, 'month', -1, now);
  assert.deepEqual(keys(periodRange(p, now)).slice(0, 2), ['2026-10-01','2026-10-31']);
  p = navigateFinancialPeriod(p, 'month', 1, now);
  p = navigateFinancialPeriod(p, 'month', 1, now);
  assert.deepEqual(p, { period: 'month' });
  assert.equal(navigateFinancialPeriod(p, 'month', 1, now), null);
  const leap = new Date('2024-03-05T11:00:00Z');
  assert.deepEqual(keys(periodRange(navigateFinancialPeriod({period:'month'}, 'month', -1, leap), leap)).slice(0, 2), ['2024-02-01','2024-02-29']);
});

test('navigation semaine, trimestre, année et intervalle libre', async () => {
  const { navigateFinancialPeriod } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
  for (const [unit, period, start, end] of [['week','week','2026-12-14','2026-12-20'], ['quarter','quarter','2026-07-01','2026-09-30'], ['year','year','2025-01-01','2025-12-31']]) {
    const p = navigateFinancialPeriod({period}, unit, -1, now);
    assert.deepEqual(keys(periodRange(p, now)).slice(0,2), [start,end]);
    assert.deepEqual(navigateFinancialPeriod(p, unit, 1, now), {period});
  }
  const p = navigateFinancialPeriod({period:'custom',start:'2026-12-01',end:'2026-12-05'}, 'custom', -1, now);
  assert.deepEqual(keys(periodRange(p, now)).slice(0,2), ['2026-11-26','2026-11-30']);
  assert.equal(navigateFinancialPeriod({period:'all'}, 'all', -1, now), null);
});

test('le passage à janvier en heure de Paris sépare les totaux mensuels sans couper la semaine ISO', () => {
  const instant = new Date('2026-12-31T23:00:00Z');
  const january = periodRange({period:'month'}, instant);
  const december = periodRange({period:'previous_month'}, instant);
  assert.deepEqual(keys(january).slice(0,2), ['2027-01-01','2027-01-01']);
  assert.deepEqual(keys(december).slice(0,2), ['2026-12-01','2026-12-31']);
  assert.ok(inFinancialRange('2026-12-31T22:59:59Z', december.start, december.end));
  assert.ok(!inFinancialRange('2026-12-31T23:00:00Z', december.start, december.end));
  assert.ok(inFinancialRange('2026-12-31T23:00:00Z', january.start, january.end));
  assert.deepEqual(keys(periodRange({period:'week'}, new Date('2027-01-03T11:00:00Z'))).slice(0,2), ['2026-12-28','2027-01-03']);
});
