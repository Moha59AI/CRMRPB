import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const sources = await Promise.all([
  readFile(new URL('../src/features/dossier/onify-vehicle-details.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/features/dossier/onify-glass-handoff.tsx', import.meta.url), 'utf8'),
]);
const compiler = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const [panelJs, handoffJs] = sources.map(compiler);

function charger(code, modules = {}) {
  const module = { exports: {} };
  runInNewContext(code, {
    exports: module.exports,
    require: (nom) => modules[nom] ?? require(nom),
  });
  return module.exports;
}

const { OnifyVehicleDetailsPanel } = charger(panelJs);
const dossier = {
  id: 'case-test',
  onify_reference: 'GLASS-TEST',
  onify_vehicle_registration: 'AA-123-BB',
  onify_vehicle_make: 'Renault',
  onify_vehicle_model: 'Clio',
  onify_synced_at: '2026-12-10T09:00:00Z',
};
const afficher = (modifications = {}) => renderToStaticMarkup(
  createElement(OnifyVehicleDetailsPanel, { dossier: { ...dossier, ...modifications } }),
);

test('les anciennes fiches gardent leur vehicule Onify sans details JSON', () => {
  const html = afficher();
  assert.match(html, /Véhicule Onify/);
  assert.match(html, /AA-123-BB/);
  assert.match(html, /Renault/);
  assert.match(html, /Clio/);
  assert.match(html, /VIN \/ numéro de série/);
  assert.match(html, /Non renseigné/);
  assert.doesNotMatch(html, /Détails techniques/);
  assert.match(html, /datetime="2026-12-10T09:00:00Z"/i);
});

test('les details importes affichent VIN, annee et kilometrage formate', () => {
  const html = afficher({
    onify_vehicle_registration: 'CC-456-DD',
    onify_vehicle_details: {
      registration: 'CC-456-DD', make: 'Peugeot', model: '308',
      vin: 'VF3SYNTHETIC000001', year: '2019', mileage: '142600',
    },
  });
  for (const valeur of ['CC-456-DD', 'Peugeot', '308', 'VF3SYNTHETIC000001', '2019']) {
    assert.ok(html.includes(valeur), valeur);
  }
  assert.match(html, /142\s600 km/);
  assert.doesNotMatch(html, /AA-123-BB|Renault|Clio/);
  assert.match(html, /break-all font-mono/);
  assert.match(html, /Kilométrage renseigné/);
});

test('la date de synchronisation du vehicule prime sur celle du dossier', () => {
  const html = afficher({ onify_vehicle_synced_at: '2026-12-10T11:00:00Z' });
  assert.match(html, /datetime="2026-12-10T11:00:00Z"/i);
  assert.doesNotMatch(html, /datetime="2026-12-10T09:00:00Z"/i);
});

test('un kilometrage nul reste une valeur et une unite deja fournie nest pas doublee', () => {
  assert.match(afficher({ onify_vehicle_details: { mileage: '0' } }), /0 km/);
  assert.match(afficher({ onify_vehicle_details: { mileage: '100 000 km' } }), /100 000 km/);
  assert.doesNotMatch(afficher({ onify_vehicle_details: { mileage: '100 000 km' } }), /km km/);
});

test('les champs vides se replient sur les champs Onify historiques', () => {
  const html = afficher({ onify_vehicle_details: { registration: '  ', make: null, model: '' } });
  assert.match(html, /AA-123-BB/);
  assert.match(html, /Renault/);
  assert.match(html, /Clio/);
});

test('un changement de plaque masque les details techniques et le VIN de lancien vehicule', () => {
  const html = afficher({
    onify_vehicle_details: {
      registration: 'CC-456-DD', make: 'Peugeot', model: '308',
      vin: 'VF3ANCIEN00000001', year: '2019', mileage: '142600', fuel: 'Diesel',
    },
    onify_vehicle_synced_at: '2026-12-10T11:00:00Z',
  });
  assert.match(html, /AA-123-BB/);
  assert.match(html, /Renault/);
  assert.match(html, /Clio/);
  assert.doesNotMatch(html, /CC-456-DD|Peugeot|308|VF3ANCIEN00000001|2019|142\s600|Diesel|Détails techniques/);
  assert.match(html, /datetime="2026-12-10T09:00:00Z"/i);
  assert.doesNotMatch(html, /datetime="2026-12-10T11:00:00Z"/i);
});

test('la meme plaque avec espaces, tirets et casse differents conserve les details techniques', () => {
  const html = afficher({
    onify_vehicle_details: { registration: 'aa 123 bb', vin: 'VF1SYNTHETIC00001', fuel: 'Essence' },
  });
  assert.match(html, /VF1SYNTHETIC00001/);
  assert.match(html, /Essence/);
  assert.match(html, /Détails techniques/);
});

test('une plaque absente du dossier ne masque pas les informations du vehicule importe', () => {
  const html = afficher({
    onify_vehicle_registration: null,
    onify_vehicle_details: { registration: 'AA-123-BB', vin: 'VF1SYNTHETIC00001' },
  });
  assert.match(html, /AA-123-BB/);
  assert.match(html, /VF1SYNTHETIC00001/);
});

test('les donnees techniques presentes sont accessibles dans un volet initialement replie', () => {
  const html = afficher({
    onify_vehicle_details: {
      first_registration: '2019-03-04', fuel: 'Diesel', gearbox: 'Manuelle',
      engine: '1.5 BlueHDi', engine_code: 'DV5', trim: 'Allure',
      fiscal_power: '6', power_hp: '130', doors: '5', body: 'Berline',
      color: 'Gris', cnit: 'TEST-CNIT', mine_type: 'TEST-MINE',
    },
  });
  assert.match(html, /<details[ >]/);
  assert.doesNotMatch(html, /<details[^>]*\bopen/);
  for (const valeur of ['04/03/2019', 'Diesel', 'Manuelle', '1.5 BlueHDi', 'DV5', 'Allure', 'Gris', 'TEST-CNIT', 'TEST-MINE']) {
    assert.ok(html.includes(valeur), valeur);
  }
  assert.match(html, /Détails techniques \(13\)/);
});

test('aucune information manquante nest remplacee par une donnee du lead ou une date invalide', () => {
  const html = afficher({
    onify_vehicle_registration: null, onify_vehicle_make: null, onify_vehicle_model: null,
    onify_vehicle_details: null, onify_synced_at: 'date invalide',
    vehicle_make: 'Valeur manuelle', vehicle_registration: 'MANUELLE',
  });
  assert.match(html, /Aucune information véhicule transmise par Onify/);
  assert.doesNotMatch(html, /Valeur manuelle|MANUELLE|Invalid Date|datetime=/i);
});

test('les valeurs externes restent du texte et ne sont pas interpretees comme du HTML', () => {
  const html = afficher({ onify_vehicle_details: { model: '<script>alert(1)</script>' } });
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

function renduEnrichissement({ role = 'advisor', documentsEnErreur = false, documentsEnChargement = false } = {}) {
  const mutations = [];
  const requete = (data, overrides = {}) => ({
    data, isLoading: false, isError: false, isFetching: false,
    refetch: async () => ({ data }), ...overrides,
  });
  const { OnifyLeadEnrichment } = charger(handoffJs, {
    '@tanstack/react-query': {
      useQueryClient: () => ({ invalidateQueries: async () => {} }),
      useQuery: ({ queryKey }) => queryKey[0] === 'onify-glass-case'
        ? requete(dossier)
        : requete([], { isError: documentsEnErreur, isLoading: documentsEnChargement }),
      useMutation: (options) => {
        mutations.push(options);
        return { isPending: false, mutate() {} };
      },
    },
    '@/components/ui/button': {
      Button: ({ children, variant: _variant, size: _size, ...props }) => createElement('button', props, children),
    },
    '@/lib/erreurs': { messageErreurBase: (message) => message },
    '@/services/cases-service': { fetchOnifyGlassCaseByLeadId() {}, prepareOnifyLeadHandoff() {} },
    '@/services/client-documents-service': { fetchClientDocumentRequests() {} },
    '@/features/integrations/onify/onify-service': { syncOnify: async () => ({ glassTransitions: 0 }) },
    '@/features/auth/auth-context': { useAuth: () => ({ profile: { role } }) },
    './onify-vehicle-details': { OnifyVehicleDetailsPanel },
    sonner: { toast: { success() {}, error() {} } },
  });
  return {
    html: renderToStaticMarkup(createElement(OnifyLeadEnrichment, { lead: { id: 'lead-test' } })),
    mutations,
  };
}

test('une panne des demandes de documents ne masque pas un vehicule Onify deja charge', () => {
  const { html } = renduEnrichissement({ documentsEnErreur: true });
  assert.match(html, /Véhicule Onify/);
  assert.match(html, /AA-123-BB/);
  assert.doesNotMatch(html, /Suivi Onify indisponible/);
});

test('le vehicule disponible saffiche sans attendre le chargement des documents', () => {
  const { html } = renduEnrichissement({ documentsEnChargement: true });
  assert.match(html, /Véhicule Onify/);
  assert.doesNotMatch(html, /Vérification du passage vers Onify/);
});

test('seul ladministrateur voit et peut declencher la synchronisation serveur', async () => {
  const admin = renduEnrichissement({ role: 'admin' });
  assert.match(admin.html, /Actualiser Onify/);
  assert.doesNotMatch(admin.html, /Actualiser l’affichage/);
  await assert.doesNotReject(() => admin.mutations[0].mutationFn());

  for (const role of ['manager', 'advisor', 'technician', 'accountant']) {
    const lecteur = renduEnrichissement({ role });
    assert.match(lecteur.html, /Actualiser l’affichage/);
    assert.doesNotMatch(lecteur.html, /Actualiser Onify/);
    assert.match(lecteur.html, /Un administrateur peut relancer/);
    await assert.rejects(() => lecteur.mutations[0].mutationFn(), /administrateur/);
  }
});
