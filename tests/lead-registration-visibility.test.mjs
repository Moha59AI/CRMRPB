import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const require = createRequire(import.meta.url);
function load(file, aliases = {}) {
  const { outputText } = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', outputText)((name) => aliases[name] ?? require(name), mod, mod.exports);
  return mod.exports;
}
const utils = load('src/lib/utils.ts');
const { LeadVehicleIdentity } = load('src/features/leads/lead-vehicle-identity.tsx', { '@/lib/utils': utils });
const render = (lead, props = {}) => renderToStaticMarkup(createElement(LeadVehicleIdentity, { lead, ...props }));

test('marque et modèle restent visibles, suivis de la plaque en clair', () => {
  const html = render({ vehicle_make: ' Citroën ', vehicle_model: 'Jumpy 2010', vehicle_registration: ' ab-123-cd ' });
  assert.match(html, /Citroën Jumpy 2010[\s\S]*data-lead-registration[\s\S]*>AB-123-CD</);
  assert.match(html, /flex-wrap/);
  assert.match(html, /whitespace-nowrap/);
  assert.doesNotMatch(html, /truncate/);
});

test('la plaque seule reste visible même lorsque le modèle est inconnu', () => {
  const html = render({ vehicle_make: null, vehicle_model: null, vehicle_registration: 'EF 456 GH' });
  assert.match(html, /data-lead-registration[\s\S]*>EF 456 GH</);
});
test('les véhicules sans plaque et les leads non qualifiés restent lisibles', () => {
  assert.match(render({ vehicle_make: 'Renault', vehicle_model: 'Clio', vehicle_registration: null }), /Renault Clio/);
  assert.doesNotMatch(render({ vehicle_make: 'Renault', vehicle_model: 'Clio', vehicle_registration: '' }), /data-lead-registration/);
  assert.equal(render({ vehicle_make: null, vehicle_model: ' ', vehicle_registration: '' }), '');
  assert.match(render({}, { placeholder: true }), />—</);
});
test('toutes les vues leads utilisent le composant dédié : mobile, tableau, pipeline, compacte', () => {
  const page = read('src/features/leads/leads-page.tsx');
  const sections = [
    ['export function ListeMobile', 'function LeadsTable'],
    ['function LeadsTable', 'function KanbanBoard'],
    ['export function KanbanCard', 'export function CompactList'],
    ['export function CompactList', 'function NewLeadDialog'],
  ];
  for (const [start, end] of sections) {
    const section = page.slice(page.indexOf(start), page.indexOf(end));
    assert.match(section, /<LeadVehicleIdentity lead=\{lead\}/, start);
  }
  assert.match(page, /Véhicule \/ plaque/);
});
test('la plaque figure en tête de fiche, avant les actions et sans supprimer le téléphone ou le vitrage', () => {
  const modal = read('src/features/dossier/dossier-modal.tsx');
  const header = modal.slice(modal.indexOf('const entete ='), modal.indexOf('const piedDePage ='));
  assert.match(header, /leadName\(lead\)[\s\S]*<LeadVehicleIdentity lead=\{lead\} showIcon[\s\S]*lead\.phone[\s\S]*lead\.glass_type[\s\S]*Appeler/);
});
