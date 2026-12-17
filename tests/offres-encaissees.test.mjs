import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/features/offres/bareme.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { calculerOffreMax: offre, lireEncaissement: lire, trouverModele, rechercherModelesOffre, existeModeleOffre, offreIndicativeAvantReglement, offreDuCatalogue, varianteChoisie, appliquerVariante, baremeValide, lireMontant } = await import(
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

test('la recherche préfixe et les accents aident au choix sans changer la correspondance exacte', () => {
  const c3 = { marque: 'Citroën', modele: 'C3' };
  const aire = { marque: 'Citroën', modele: 'C3 Aircross' };
  const golf = { marque: 'Volkswagen', modele: 'Golf' };
  const megane = { marque: 'Renault', modele: 'Mégane IV' };
  const cat = [aire, c3, golf, megane];
  assert.deepEqual(rechercherModelesOffre(cat, 'citroen C3'), [c3, aire]);
  assert.deepEqual(rechercherModelesOffre(cat, 'C3 air'), [aire]);
  assert.deepEqual(rechercherModelesOffre(cat, 'vw go'), [golf]);
  assert.deepEqual(rechercherModelesOffre(cat, 'megan'), [megane]);
  assert.deepEqual(rechercherModelesOffre(cat, ''), []);
  assert.equal(trouverModele(cat, 'Citroën', 'C3 Air'), null);
  assert.equal(existeModeleOffre(cat, 'citroen ', 'C3'), true);
  assert.equal(existeModeleOffre(cat, 'Citroën', 'C3 Picasso'), false);
});

test('la référence manuelle n’est proposée que sans facture active et respecte minimum et plafonds', () => {
  const m = { offre_indicative: 185, plafond: 185 };
  assert.equal(offreIndicativeAvantReglement(m, r, { statut: 'absent' }), 185);
  assert.equal(offreIndicativeAvantReglement(m, r, { statut: 'en_attente' }), null);
  assert.equal(offreIndicativeAvantReglement(m, r, { statut: 'a_verifier' }), null);
  assert.equal(offreIndicativeAvantReglement(m, r, { statut: 'solde', ttc: 875, tva: 20 }), null);
  assert.equal(offreIndicativeAvantReglement({ offre_indicative: 75 }, r, { statut: 'absent' }), r.offre_min);
  assert.equal(offreIndicativeAvantReglement({ offre_indicative: 475 }, r, { statut: 'absent' }), r.plafond_superieur);
  assert.equal(offreIndicativeAvantReglement({ offre_indicative: null }, r, { statut: 'absent' }), null);
});

test('la création ne peut écraser un modèle du catalogue, et le nouveau repère ne modifie pas les droits', async () => {
  const ui = await readFile(new URL('../src/features/offres/modele-offre-editor.tsx', import.meta.url), 'utf8');
  const service = await readFile(new URL('../src/features/offres/offres-service.ts', import.meta.url), 'utf8');
  const sql = await readFile(new URL('../supabase/migrations/20261216114500_offre_indicative_modele.sql', import.meta.url), 'utf8');
  assert.match(ui, /profile\?\.role === 'admin'/);
  assert.match(ui, /!impersonation/);
  assert.match(ui, /reference_encaissee_ttc: null/);
  assert.match(service.split('export async function ajouterModeleOffre')[1], /\.insert\(/);
  assert.doesNotMatch(service.split('export async function ajouterModeleOffre')[1], /upsert/);
  assert.doesNotMatch(sql, /create policy|drop policy|grant |update public/);
});

test('le catalogue partage le montant de la fiche : édition manuelle, estimation puis non renseigné', () => {
  const m = { reference_encaissee_ttc: 955, reference_achat_ht: 50, plafond: null };
  assert.deepEqual(offreDuCatalogue(m, r), { montant: 210, origine: 'calculee' });
  assert.deepEqual(offreDuCatalogue({ ...m, offre_indicative: 185 }, r), { montant: 185, origine: 'manuelle' });
  assert.deepEqual(offreDuCatalogue({ ...m, offre_indicative: 220, plafond: 195 }, r), { montant: 195, origine: 'manuelle' });
  assert.equal(offreDuCatalogue({ ...m, reference_encaissee_ttc: null }, r), null);
  assert.deepEqual(offreDuCatalogue({ ...m, reference_achat_ht: null, offre_indicative: 30 }, r), { montant: 150, origine: 'manuelle' });
  // Un règlement réel minoré garde son propre palier.
  assert.equal(offre(r, 725, 50, 20, m.plafond).montant, 150);
});

test('la recherche du catalogue admin ne coupe pas les correspondances à huit', () => {
  const tout = Array.from({ length: 205 }, (_, i) => ({ marque: 'Renault', modele: 'Clio ' + (i + 1) }));
  assert.equal(rechercherModelesOffre(tout, 'ren clio', tout.length).length, 205);
});

test('modifier le montant cible uniquement la ligne et non les dossiers ni les autres paramètres', async () => {
  const service = await readFile(new URL('../src/features/offres/offres-service.ts', import.meta.url), 'utf8');
  const miseAJour = service.split('export async function modifierOffreIndicative')[1].split('export async function ajouterModeleOffre')[0];
  assert.match(miseAJour, /update\(\{ offre_indicative: montant \}\)/);
  assert.match(miseAJour, /eq\('workspace_id', espace\)\.eq\('marque', modele.marque\)\.eq\('modele', modele.modele\)/);
  assert.match(miseAJour, /\.single\(\)/);
  assert.match(service, /\.order\('marque'\)\.order\('modele'\)\.range\(/);
});

test('le catalogue dispose d’un défilement dans la coque du CRM sans défilement imbriqué sur mobile', async () => {
  const layout = await readFile(new URL('../src/features/settings/settings-layout.tsx', import.meta.url), 'utf8');
  assert.match(layout, /useMatch\('\/settings\/offres'\)/);
  assert.match(layout, /pageOffres \? 'min-h-0 flex-1 overflow-y-auto md:overflow-hidden' : 'min-h-full'/);
  assert.match(layout, /pageOffres \? 'shrink-0 md:flex-1 md:overflow-y-auto'/);
  const page = await readFile(new URL('../src/features/settings/offres-page.tsx', import.meta.url), 'utf8');
  assert.match(page, /rounded-lg border sm:overflow-x-auto/);
});

test('une variante choisie s’applique sans deviner le véhicule ni remplacer l’offre générale', () => {
  const parent = { marque:'Peugeot', modele:'208', reference_achat_ht:80, reference_encaissee_ttc:980, plafond:160, offre_indicative:160 };
  const avecCamera = { id:'camera', active:true, marque:'Peugeot', modele:'208', generation:'II', options_vitrage:'Avec caméra', montant:185, reference_achat_ht:110 };
  const inactive = { ...avecCamera, id:'archive', active:false };
  const autre = { ...avecCamera, id:'autre', modele:'2008' };
  const importee = { ...avecCamera, id:'importee', active:false, montant:null };
  const catalogue = [avecCamera,inactive,autre,importee];
  assert.equal(varianteChoisie(catalogue,parent,'importee'),null);
  assert.equal(appliquerVariante(parent,importee),parent);
  assert.equal(varianteChoisie(catalogue,parent,undefined),null);
  assert.equal(varianteChoisie(catalogue,parent,'archive'),null);
  assert.equal(varianteChoisie(catalogue,parent,'autre'),null);
  const choisie = varianteChoisie(catalogue,parent,'camera');
  assert.equal(choisie,avecCamera);
  const effective = appliquerVariante(parent,choisie);
  assert.equal(offreDuCatalogue(effective,r).montant,185);
  assert.equal(effective.reference_achat_ht,110);
  assert.equal(offreDuCatalogue(parent,r).montant,160);
  assert.equal(offre(r,801,110,20,effective.plafond).montant,150);
  assert.equal(offre(r,1100,110,20,effective.plafond).montant,180);
});
