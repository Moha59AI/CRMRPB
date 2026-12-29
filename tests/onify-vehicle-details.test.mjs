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
  readFile(new URL('../src/features/dossier/lead-overview-summary.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/features/dossier/options-pare-brise.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/features/leads/franchise-input.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/features/leads/franchise.ts', import.meta.url), 'utf8'),
]);
const compiler = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const [detailsJs, handoffJs, summaryJs, optionsJs, franchiseInputJs, franchiseJs] = sources.map(compiler);

function charger(code, modules = {}) {
  const module = { exports: {} };
  runInNewContext(code, {
    exports: module.exports,
    require: (nom) => modules[nom] ?? require(nom),
  });
  return module.exports;
}

const { OnifyVehicleDetails } = charger(detailsJs);
const dossier = {
  id: 'case-test',
  onify_reference: 'GLASS-TEST',
  onify_vehicle_registration: 'AA-123-BB',
  onify_vehicle_make: 'Renault',
  onify_vehicle_model: 'Clio',
  onify_synced_at: '2026-12-10T09:00:00Z',
};
const afficher = (modifications = {}, registration = dossier.onify_vehicle_registration) => renderToStaticMarkup(
  createElement(OnifyVehicleDetails, { dossier: { ...dossier, ...modifications }, registration }),
);

test('les anciennes fiches sans details JSON gardent les champs techniques sans ajouter un bloc vehicule', () => {
  const html = afficher();
  assert.match(html, /VIN \/ numéro de série/);
  assert.match(html, /Non renseigné/);
  assert.doesNotMatch(html, /Détails techniques/);
  assert.doesNotMatch(html, /Véhicule Onify|<section|<h[1-6]|Immatriculation|Marque|Modèle|AA-123-BB|Renault|Clio/);
  assert.match(html, /Caractéristiques importées d’Onify/);
  assert.match(html, /datetime="2026-12-10T09:00:00Z"/i);
});

test('les details importes affichent VIN, annee et kilometrage formate', () => {
  const html = afficher({
    onify_vehicle_registration: 'CC-456-DD',
    onify_vehicle_details: {
      registration: 'CC-456-DD', make: 'Peugeot', model: '308',
      vin: 'VF3SYNTHETIC000001', year: '2019', mileage: '142600',
    },
  }, 'CC-456-DD');
  for (const valeur of ['VF3SYNTHETIC000001', '2019']) {
    assert.ok(html.includes(valeur), valeur);
  }
  assert.match(html, /142\s600 km/);
  assert.doesNotMatch(html, /AA-123-BB|Renault|Clio|CC-456-DD|Peugeot|308/);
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

test('les champs techniques inconnus restent explicites sans dupliquer lidentite du vehicule', () => {
  const html = afficher({ onify_vehicle_details: { registration: '  ', make: null, model: '' } });
  assert.equal((html.match(/Non renseigné/g) ?? []).length, 3);
  assert.doesNotMatch(html, /AA-123-BB|Renault|Clio|Immatriculation|Marque|Modèle/);
});

test('un changement de plaque masque les details techniques et le VIN de lancien vehicule', () => {
  const html = afficher({
    onify_vehicle_details: {
      registration: 'CC-456-DD', make: 'Peugeot', model: '308',
      vin: 'VF3ANCIEN00000001', year: '2019', mileage: '142600', fuel: 'Diesel',
    },
    onify_vehicle_synced_at: '2026-12-10T11:00:00Z',
  });
  assert.match(html, /Non renseigné/);
  assert.doesNotMatch(html, /CC-456-DD|Peugeot|308|VF3ANCIEN00000001|2019|142\s600|Diesel|Détails techniques/);
  assert.match(html, /datetime="2026-12-10T09:00:00Z"/i);
  assert.doesNotMatch(html, /datetime="2026-12-10T11:00:00Z"/i);
});

test('la meme plaque importee et saisie avec espaces, tirets et casse differents conserve les details techniques', () => {
  const html = afficher({
    onify_vehicle_details: { registration: 'aa 123 bb', vin: 'VF1SYNTHETIC00001', fuel: 'Essence' },
  }, 'aA-123 bB');
  assert.match(html, /VF1SYNTHETIC00001/);
  assert.match(html, /Essence/);
  assert.match(html, /Détails techniques/);
});

test('une plaque absente du dossier ne masque pas les informations du vehicule importe', () => {
  const html = afficher({
    onify_vehicle_registration: null,
    onify_vehicle_details: { registration: 'AA-123-BB', vin: 'VF1SYNTHETIC00001' },
  });
  assert.match(html, /VF1SYNTHETIC00001/);
});

const detailsConnus = {
  registration: 'AA-123-BB', vin: 'VF1SYNTHETIC00001', year: '2019', mileage: '123456', fuel: 'Essence',
};

for (const registration of ['CC-456-DD', '', '  ', null]) {
  test(`une plaque modifiee ou effacee dans le brouillon masque lancien vehicule (${registration ?? 'null'})`, () => {
    const html = afficher({ onify_vehicle_details: detailsConnus }, registration);
    assert.match(html, /Les informations Onify seront affichées lorsque le dossier correspondra à cette immatriculation/);
    assert.doesNotMatch(html, /VF1SYNTHETIC00001|2019|123\s456|Essence|Détails techniques|datetime=|Dernière synchronisation/i);
  });
}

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
  assert.equal((html.match(/Non renseigné/g) ?? []).length, 3);
  assert.doesNotMatch(html, /Valeur manuelle|MANUELLE|Invalid Date|datetime=/i);
});

test('les valeurs externes restent du texte et ne sont pas interpretees comme du HTML', () => {
  const html = afficher({ onify_vehicle_details: { trim: '<script>alert(1)</script>' } });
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
    sonner: { toast: { success() {}, error() {} } },
  });
  return {
    html: renderToStaticMarkup(createElement(OnifyLeadEnrichment, { lead: { id: 'lead-test' } })),
    mutations,
  };
}

test('une panne des demandes de documents ne masque pas le suivi Onify et ne recree aucun panneau vehicule', () => {
  const { html } = renduEnrichissement({ documentsEnErreur: true });
  assert.match(html, /Fiche enrichie par Onify/);
  assert.doesNotMatch(html, /Véhicule Onify|VIN \/ numéro de série|AA-123-BB/);
  assert.doesNotMatch(html, /Suivi Onify indisponible/);
});

test('le suivi disponible saffiche sans attendre les documents et sans doubler les donnees vehicule', () => {
  const { html } = renduEnrichissement({ documentsEnChargement: true });
  assert.match(html, /Fiche enrichie par Onify/);
  assert.doesNotMatch(html, /Véhicule Onify|VIN \/ numéro de série|AA-123-BB/);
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

const Checkbox = require('@radix-ui/react-checkbox').Root;
const { OptionsPareBrise } = charger(optionsJs, {
  '@/components/ui/checkbox': { Checkbox },
  '@/components/ui/label': { Label: (props) => createElement('label', props) },
});
const contenuSimple = ({ children }) => createElement('div', null, children);
const { FranchiseInput } = charger(franchiseInputJs, {
  '@/components/ui/input': { Input: (props) => createElement('input', props) },
  '@/components/ui/label': { Label: (props) => createElement('label', props) },
  './franchise': charger(franchiseJs),
});
const { LeadOverviewSummary } = charger(summaryJs, {
  '@/components/ui/button': { Button: ({ children }) => createElement('button', { type: 'button' }, children) },
  '@/components/ui/input': { Input: (props) => createElement('input', props) },
  '@/components/ui/label': { Label: (props) => createElement('label', props) },
  '@/components/ui/select': {
    Select: contenuSimple, SelectContent: contenuSimple, SelectItem: contenuSimple,
    SelectTrigger: ({ children, id }) => createElement('button', { type: 'button', id }, children),
    SelectValue: ({ placeholder }) => createElement('span', null, placeholder),
  },
  '@/lib/utils': { cn: (...classes) => classes.filter((classe) => typeof classe === 'string').join(' ') },
  '@/services/adresse-service': { lienItineraire: () => null },
  '@/features/leads/lead-shared': { LIBELLE_VITRAGE: { windshield: 'Pare-brise' } },
  '@/features/leads/lead-address-fields': { LeadAddressFields: ({idPrefix}) => createElement('label', { htmlFor: idPrefix }, 'Adresse') },
  '@/features/leads/lead-referrer-field': { LeadReferrerField: ({ value }) => createElement('label', null, `Parrain ou marraine : ${value ?? 'non renseigné'}`) },
  '@/features/leads/franchise-input': { FranchiseInput },
  '@/features/leads/champ-assureur': { ChampAssureur: ({id}) => createElement('label', { htmlFor: id }, 'Assureur') },
  '@/features/offres/offre-dossier': { OffreDossier: ({ complement }) => createElement('div', null, complement) },
  '@/features/offres/modele-offre-editor': { ModeleOffreEditor: ({ lead }) => createElement('div', null,
    createElement('label', null, 'Marque'), createElement('input', { value: lead.vehicle_make, readOnly: true }),
    createElement('label', null, 'Modèle du véhicule'), createElement('input', { value: lead.vehicle_model, readOnly: true }),
  ) },
  '@/features/offres/offres-service': { useCatalogueOffres: () => ({ isSuccess: false }) },
  './gift-guide-dialog': { GiftGuideDialog: () => null },
  './onify-vehicle-details': { OnifyVehicleDetails },
  './options-pare-brise': { OptionsPareBrise },
});

const lead = Object.freeze({
  id: 'lead-test', first_name: 'Jean', last_name: 'Test', phone: '0600000000', email: 'test@example.invalid',
  address: '1 rue de test', city: 'Lille', postal_code: '59000',
  vehicle_registration: 'AA-123-BB', vehicle_make: 'Marque saisie', vehicle_model: 'Modèle saisi',
  glass_type: 'windshield', has_adas_camera: null, insurance: 'Assureur', offer: 'Offre saisie',
});

function resumeAffiche(modifications = {}, onifyCase = { ...dossier, onify_vehicle_details: detailsConnus }) {
  const saisie = Object.freeze({ ...lead, ...modifications });
  const updates = [];
  const html = renderToStaticMarkup(createElement(LeadOverviewSummary, {
    lead: saisie, onifyCase, onUpdate: (valeur) => updates.push(valeur),
  }));
  return { html, saisie, updates };
}

test('le rendu reel regroupe les informations Onify dans Vehicule et vitrage sans doublon ni modification du brouillon', () => {
  const { html, saisie, updates } = resumeAffiche();
  const debutVehicule = html.indexOf('Véhicule et assurance');
  const vin = html.indexOf('VF1SYNTHETIC00001');
  const finVehicule = html.indexOf('Offre et rendez-vous');
  assert.ok(debutVehicule >= 0 && vin > debutVehicule && finVehicule > vin);
  for (const label of ['Immatriculation', 'Marque', 'Modèle du véhicule']) {
    assert.equal((html.match(new RegExp(`>${label}<`, 'g')) ?? []).length, 1, label);
  }
  assert.doesNotMatch(html, /Véhicule Onify/);
  assert.match(html, /value="Marque saisie"/);
  assert.match(html, /value="Modèle saisi"/);
  assert.deepEqual(updates, []);
  assert.equal(saisie.vehicle_make, 'Marque saisie');
});

test('le formulaire transmet sa plaque en brouillon et masque les caracteristiques de la precedente voiture', () => {
  for (const registration of ['CC-456-DD', '']) {
    const { html, updates } = resumeAffiche({ vehicle_registration: registration });
    assert.match(html, /Les informations Onify seront affichées lorsque le dossier correspondra à cette immatriculation/);
    assert.doesNotMatch(html, /VF1SYNTHETIC00001|123\s456|Détails techniques/);
    assert.deepEqual(updates, []);
  }
});

test('une fiche sans dossier Onify conserve ses champs de saisie sans inventer des caracteristiques', () => {
  const { html, updates } = resumeAffiche({}, null);
  assert.match(html, /Véhicule et assurance/);
  assert.match(html, /value="AA-123-BB"/);
  assert.doesNotMatch(html, /VIN \/ numéro de série|Caractéristiques importées d’Onify|Véhicule Onify/);
  assert.deepEqual(updates, []);
});

test('la saisie reste directe et place toutes les coordonnées avant le véhicule et l’assurance', () => {
  const { html, updates } = resumeAffiche();
  const labels = ['Nom', 'Prénom', 'E-mail', 'Adresse', 'Numéro de téléphone', 'Modèle du véhicule', 'Assureur'];
  const indices = labels.map(label => html.indexOf(`>${label}<`));
  assert.ok(indices.every((index, i) => index >= 0 && (i === 0 || index > indices[i-1])), indices.join(','));
  assert.equal((html.match(/>Cadeau \/ offre annoncé au client</g) ?? []).length, 1);
  assert.match(html, /Une seule sauvegarde pour la fiche/);
  assert.deepEqual(updates, []);
});

test('le parrain se voit dans la fiche après la création et pas pour une autre source', () => {
  const referral = resumeAffiche({ acquisition_source: 'referral', referrer_lead_id: 'parrain-test' }).html;
  assert.match(referral, /Parrain ou marraine : parrain-test/);
  assert.doesNotMatch(resumeAffiche({ acquisition_source: 'google' }).html, /Parrain ou marraine/);
});

test('les deux options sont visibles dans la fiche et ne présument pas une absence', () => {
  const { html, updates } = resumeAffiche();
  const options = html.indexOf('Options du pare-brise');
  assert.ok(options > html.indexOf('Véhicule et assurance') && options < html.indexOf('Détails du vitrage'));
  assert.equal((html.match(/aria-checked="mixed"/g) ?? []).length, 2);
  assert.match(html, /Caméra ADAS/);
  assert.match(html, /Capteur de pluie/);
  assert.deepEqual(updates, []);
});

test('la fiche distingue présence et absence confirmées', () => {
  const { html, updates } = resumeAffiche({ has_adas_camera: true, has_rain_sensor: false });
  assert.match(html, /aria-checked="true"/);
  assert.match(html, /aria-checked="false"/);
  assert.match(html, />Présent</);
  assert.match(html, />Absent</);
  assert.doesNotMatch(html, /aria-checked="mixed"/);
  assert.deepEqual(updates, []);
});

test('les options envoient des patches indépendants et peuvent revenir à inconnu', () => {
  const updates = [];
  const group = OptionsPareBrise({
    lead: { ...lead, has_rain_sensor: true },
    onUpdate: (patch) => updates.push(JSON.stringify(patch)),
  });
  const control = group.props.children[1].props.children;
  const [camera, pluie] = control.map((option) => option.props.children);
  camera[0].props.children[0].props.onCheckedChange(true);
  camera[1].props.children[1].props.onClick();
  pluie[0].props.children[0].props.onCheckedChange(false);
  pluie[1].props.children[1].props.onClick();
  assert.deepEqual(updates, [
    '{"has_adas_camera":true}', '{"has_adas_camera":false}',
    '{"has_rain_sensor":false}', '{"has_rain_sensor":null}',
  ]);
});

test('les deux cases restent lisibles mais désactivées en consultation', () => {
  const html = renderToStaticMarkup(createElement(OptionsPareBrise, {
    lead: { ...lead, has_rain_sensor: null }, onUpdate: () => assert.fail(), disabled: true,
  }));
  assert.equal((html.match(/data-disabled=""/g) ?? []).length, 2);
  assert.doesNotMatch(html, /Marquer absent|Remettre à vérifier/);
});
