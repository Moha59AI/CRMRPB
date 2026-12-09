import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/features/dossier/gift-guide.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { calculerBudgetCadeau, centimes, lireGuide } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64')
);

// Valeurs fictives, indépendantes du barème privé de chaque atelier.
const r = { minimumReste: 300, minimumOffre: 100, offreHaute: 180, debutVariable: 700, debutFixe: 800, plafondVariable: 160, pas: 10 };
const budget = (ttc, achat, franchise = 0, assurance = ttc - franchise) =>
  calculerBudgetCadeau(r, { facture: ttc, assurance, franchise, achat });

test('centimes : accepte les décimales françaises et différencie zéro d’un montant inconnu', () => {
  assert.equal(centimes('12,32'), 1232);
  assert.equal(centimes('0'), 0);
  for (const value of ['', '-2', '1e3', '2.345']) assert.equal(centimes(value), null);
});

test('paliers fixes et variables sur leurs bornes, arrondis au centime', () => {
  assert.equal(budget(69999, 5000).offre, 10000);
  assert.equal(budget(70000, 13333).offre, 15000);
  assert.equal(budget(70000, 13334).offre, 14000);
  assert.equal(budget(79999, 5000).offre, 16000);
  assert.equal(budget(80000, 5000).offre, 18000);
  assert.ok(budget(80000, 20000).message);
});

test('calcule sur la prise en charge effective et refuse les données incohérentes', () => {
  const partiel = budget(75000, 8000, 2000, 58000);
  assert.deepEqual(partiel, { offre: 12000, franchise: 2000, reste: 30000 });
  assert.ok(budget(75000, 8000, 3000, 75000).message);
  assert.ok(budget(75000, null).message);
  assert.ok(budget(75000, 8000, null).message);
  assert.ok(budget(75000, 0).message);
});

test('valide le catalogue avant de chiffrer', () => {
  assert.deepEqual(lireGuide({ rules: r, variants: [] }), { rules: r, variants: [] });
  assert.throws(() => lireGuide({ rules: { ...r, pas: 0 }, variants: [] }));
  assert.throws(() => lireGuide({ rules: r, variants: [{}] }));
});
