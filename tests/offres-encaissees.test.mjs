import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/features/offres/bareme.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { calculerOffreMax: offre, lireEncaissement: lire, trouverModele, baremeValide, lireMontant } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64')
);
// Valeurs fictives ; le barème réel ne fait pas partie du dépôt.
const r = { reste_min_ht: 325, offre_min: 150, seuil_intermediaire_ttc: 850, plafond_intermediaire: 190, seuil_superieur_ttc: 950, plafond_superieur: 210, pas: 10 };
const base = { status: 'paid', amount_paid: 875, amount_ttc: 1105,
  remaining_amount: 0, payment_data_complete: true, credit_data_complete: true, tva_rate: 20 };

test('minoration : applique le palier du montant réglé, jamais celui de la facture', () => {
  const lu = lire({ statut: 'solde', ttc: base.amount_paid, tva: base.tva_rate });
  assert.deepEqual(lu, { statut: 'solde', ttc: 875, tva: 20 });
  assert.equal(offre(r, lu.ttc, 115, lu.tva, null).montant, 190);
  assert.equal(offre(r, base.amount_ttc, 115, lu.tva, null).montant, 210);
});

test('franchit les paliers au centime et applique le minimum si le reste est insuffisant', () => {
  for (const [ttc, max] of [[849.99, 150], [850, 190], [949.99, 190], [950, 210]]) {
    assert.equal(offre(r, ttc, 50, 20, null).montant, max);
  }
  assert.equal(offre(r, 950, 268.33, 20, null).montant, 190);
  assert.deepEqual(offre(r, 950, 316.68, 20, null), { statut: 'calcule', montant: r.offre_min, margeInsuffisante: true });
  assert.equal(offre(r, 950, 50, 20, 187).montant, 180);
  assert.equal(offre(r, 950, 50, 20, 280).montant, 210);
  assert.equal(offre(r, 1000, null, 20, null).statut, 'incomplet');
});

test('aucune réponse, ou une réponse invalide, ne se confond avec une absence de facture', () => {
  assert.equal(lire(null).statut, 'a_verifier');
  assert.equal(lire({ statut: 'absent' }).statut, 'absent');
  assert.equal(lire({ statut: 'en_attente' }).statut, 'en_attente');
  assert.equal(lire({ statut: 'solde', ttc: 875, tva: null }).statut, 'a_verifier');
  assert.equal(lire({ statut: 'solde', ttc: 0, tva: 20 }).statut, 'a_verifier');
});

test('le calcul suit une modification d’administration et une TVA connue différente', () => {
  assert.equal(offre({ ...r, plafond_superieur: 230 }, 1100, 80, 20, null).montant, 230);
  assert.equal(offre(r, 600, 100, 0, null).montant, 150);
  assert.equal(offre(r, 600, 100, 20, null).margeInsuffisante, true);
  assert.equal(baremeValide({ ...r, offre_min: 300 }), false);
  assert.equal(baremeValide({ ...r, seuil_intermediaire_ttc: 960 }), false);
  assert.equal(lireMontant(''), null);
  assert.equal(lireMontant('100,27'), 100.27);
});

test('les véhicules aux noms proches ne se confondent pas', () => {
  const c3 = { marque: 'Citroën', modele: 'C3' };
  const air = { marque: 'Citroën', modele: 'C3 Aircross' };
  const golf = { marque: 'Volkswagen', modele: 'Golf' };
  const cat = [c3, air, golf];
  assert.equal(trouverModele(cat, 'CITROEN', 'C3'), c3);
  assert.equal(trouverModele(cat, 'Citroën', 'Citroën C3 Aircross'), air);
  assert.equal(trouverModele(cat, 'vw', 'Golf'), golf);
  assert.equal(trouverModele(cat, 'Citroën', 'C3 Picasso'), null);
  assert.equal(trouverModele(cat, 'Volkswagen', 'C3'), null);
  assert.equal(trouverModele([c3, c3], 'Citroën', 'C3'), null);
});

test('le minimum modifiable reste prioritaire sans transformer un coût inconnu en offre', () => {
  const regles = { ...r, offre_min: 175 };
  assert.deepEqual(offre(regles, 450, 470, 20, null), { statut: 'calcule', montant: 175, margeInsuffisante: true });
  assert.deepEqual(offre(regles, 950, 50, 20, 160), { statut: 'calcule', montant: 175, margeInsuffisante: false });
  assert.deepEqual(offre(regles, 950, 316.67, 20, null), { statut: 'calcule', montant: 175, margeInsuffisante: true });
  assert.equal(offre(regles, null, 50, 20, null).statut, 'incomplet');
  assert.equal(offre(regles, 950, null, 20, null).statut, 'incomplet');
});
