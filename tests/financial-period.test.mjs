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
