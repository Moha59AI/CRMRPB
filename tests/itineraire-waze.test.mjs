import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
const read = (file) => readFile(new URL('../' + file, import.meta.url), 'utf8');
const service = await read('src/services/adresse-service.ts');
const { code } = await transform(service, { loader: 'ts', format: 'esm' });
const { lienItineraire } = await import('data:text/javascript,' + encodeURIComponent(code));

function params(href) {
  const url = new URL(href);
  assert.equal(url.origin,'https://waze.com');
  assert.equal(url.pathname,'/ul');
  assert.equal(url.searchParams.get('navigate'),'yes');
  return url.searchParams;
}
test('Waze universel est prioritaire pour coordonnées exactes, sans données client supplémentaires', () => {
  const p = params(lienItineraire({
    latitude: 50.1234, longitude: 3.1256, geo_precision: 'exact',
    address: 'Adresse fictive', postal_code: '59000', city: 'Ville fictive',
    phone: 'secret-fixture', first_name: 'secret-fixture', lead_id: 'secret-fixture',
  }));
  assert.equal(p.get('ll'),'50.1234,3.1256');
  assert.equal(p.get('q'),null);
  assert.deepEqual([...p.keys()],['ll','navigate']);
  // Les appelants qui ont déjà vérifié la précision peuvent omettre le champ.
  assert.equal(params(lienItineraire({latitude:0,longitude:10})).get('ll'),'0,10');
});
test('l’adresse est encodée, le lien ne contient que destination et navigation', () => {
  const p = params(lienItineraire({address:'  12 rue d’Été & Fils #A  ',postal_code:' 59000 ', city:'Lille'}));
  assert.equal(p.get('q'),'12 rue d’Été & Fils #A 59000 Lille');
  assert.deepEqual([...p.keys()],['q','navigate']);
  assert.equal(p.get('ll'),null);
});
test('coordonnées invalides ou ambiguës : repli adresse, sinon aucun itinéraire', () => {
  for (const coords of [
    {latitude:50,longitude:NaN}, {latitude:Infinity,longitude:3},
    {latitude:91,longitude:3}, {latitude:50,longitude:-181},
    {latitude:50,longitude:null}, {latitude:'50',longitude:3},
    {latitude:50,longitude:3,geo_precision:'approximatif'},
    {latitude:50,longitude:3,geo_precision:null},
  ]) {
    assert.equal(params(lienItineraire({...coords,address:'Lieu fictif'})).get('q'),'Lieu fictif');
    assert.equal(lienItineraire(coords),null);
  }
  assert.equal(lienItineraire({address:'  ',postal_code:null,city:''}),null);
  assert.equal(lienItineraire({}),null);
});
test('tous les boutons Itinéraire passent par le service Waze, sans modifier la carte ni GPS', async () => {
  const files = await Promise.all([
    'src/features/calendar/calendar-page.tsx',
    'src/features/calendar/carte-interventions.tsx',
    'src/features/dossier/lead-overview-summary.tsx',
    'src/features/leads/lead-qualification.tsx',
    'src/features/interventions/intervention-carte-liste.tsx',
    'src/features/cases/cases-page.tsx',
  ].map(read));
  for (const file of files) {
    assert.match(file, /lienItineraire\(/);
    assert.doesNotMatch(file, /google\.com\/maps\/dir|waze:\/\//i);
  }
  assert.match(files[0], /appointment\.address\?\.trim\(\) \? \{[\s\S]*?latitude: appointment\.latitude,[\s\S]*?geo_precision: appointment\.geo_precision/);
  assert.match(files[0], /<PhotosRendezVousPlanning/);
  assert.match(files[1], /const itineraire = exact \? lienItineraire/);
  assert.match(files[4], /geo_precision: i\.geo_precision/);
  assert.match(files[5], /const routeHref = lienItineraire/);
});
