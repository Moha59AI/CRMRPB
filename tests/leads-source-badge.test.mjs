import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('les six sources commerciales ont des couleurs distinctes sans assimiler un webhook à une pub', async () => {
  const [badge, source] = await Promise.all([
    read('src/features/leads/source-badge.tsx'),
    read('src/features/leads/acquisition-source.ts'),
  ]);
  assert.match(badge, /option.color/);
  assert.match(badge, /whitespace-nowrap/);
  for (const [label, color] of [
    ['Google', 'emerald'], ['Site web', 'cyan'], ['Google Ads', 'blue'], ['Meta', 'violet'],
    ['Parrainage', 'amber'], ['Source inconnue', 'gray'],
  ]) assert.match(source, new RegExp(`label: '${label}'[^]*?dot: 'bg-${color}-`));
  assert.doesNotMatch(source, /source === 'webhook'/);
});

test('la création exige un canal choisi, tout en conservant l’entrée manuelle', async () => {
  const page = await read('src/features/leads/leads-page.tsx');
  const dialog = page.slice(page.indexOf('function NewLeadDialog'));
  assert.ok(dialog.indexOf('<LeadAddressFields') < dialog.indexOf('id="new-lead-source"'));
  assert.ok(dialog.indexOf('id="new-lead-source"') < dialog.indexOf('{/* Vehicle */}'));
  assert.match(dialog, /acquisition_source: '' as AcquisitionSource/);
  assert.match(dialog, /!form.acquisition_source/);
  assert.match(dialog, /createLead\(\{\s*\.\.\.form,\s*source: 'manual',\s*acquisition_source: form\.acquisition_source,/);
});

test('le tableau reserve une vraie largeur aux informations de traitement', async () => {
  const [page, css, statusBadge] = await Promise.all([
    read('src/features/leads/leads-page.tsx'),
    read('src/index.css'),
    read('src/features/leads/status-badge.tsx'),
  ]);

  assert.match(page, /crm-leads-table table-fixed md:min-w-\[1580px\]/);
  assert.match(page, /<col className="w-\[145px\]" \/>/);
  assert.match(page, /truncate text-sm font-bold text-foreground/);
  assert.match(css, /\.crm-leads-table thead th/);
  assert.match(statusBadge, /whitespace-nowrap/);
});

test('la source reste visible dans toutes les vues de leads', async () => {
  const page = await read('src/features/leads/leads-page.tsx');

  assert.ok(
    (page.match(/<SourceBadge source=\{lead\.source\}/g) ?? []).length >= 4,
    'le badge source doit etre rendu sur mobile, tableau, kanban et liste compacte',
  );
});

test('la première migration des canaux préserve les anciens dossiers et la source technique', async () => {
  const sql = await read('supabase/migrations/20261217143024_lead_acquisition_source.sql');
  assert.match(sql, /new\.acquisition_source is null/);
  assert.match(sql, /new\.source = 'webhook'/);
  assert.match(sql, /new\.raw_payload ->> 'source' = 'site_web'/);
  assert.match(sql, /new\.raw_payload ->> 'event_type' in \('website_booking', 'website_contact'\)/);
  assert.doesNotMatch(sql, /update public\.leads|new\.source :=/i);
});
