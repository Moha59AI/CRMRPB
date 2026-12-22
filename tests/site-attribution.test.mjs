import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createClient } from '@supabase/supabase-js';
import ts from 'typescript';

const read = (file) => readFile(new URL(`../src/${file}`, import.meta.url), 'utf8');

async function load(file, modules = {}) {
  const { outputText } = ts.transpileModule(await read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  runInNewContext(outputText, { exports, require: (name) => modules[name] });
  return exports;
}

const site = await load('features/leads/site-attribution.ts');
const payload = { source: 'site_web', event_type: 'website_booking', page_path: '/lp' };
const lead = { source: 'webhook', acquisition_source: 'google_ads', raw_payload: payload };

test('seuls les formulaires du site portant le chemin canonique /lp sont identifiés', () => {
  assert.equal(site.sitePage(lead), 'lp');
  assert.equal(site.sitePage({ ...lead, raw_payload: { ...payload, event_type: 'website_contact' } }), 'lp');
  for (const source of ['manual', 'import', 'meta', 'google_ads']) {
    assert.equal(site.sitePage({ ...lead, source }), null);
  }
  for (const raw_payload of [
    null, {},
    { ...payload, source: 'test_local_formulaires' }, { ...payload, event_type: 'website_pro_booking' },
  ]) assert.equal(site.sitePage({ ...lead, raw_payload }), null);
  for (const page_path of ['/', '/prendre-rdv.php', '/lp-test', '/contact']) {
    assert.equal(site.sitePage({ ...lead, raw_payload: { ...payload, page_path } }), 'classic');
  }
  for (const page_path of [undefined, null, '', '//other/lp', 'https://other.invalid/lp']) {
    assert.equal(site.sitePage({ ...lead, raw_payload: { ...payload, page_path, message: '/lp' } }), 'unknown');
  }
});

test('chaque page de résultats applique le filtre site avant pagination, indépendamment du canal', async () => {
  const requests = [];
  const supabase = createClient('https://mock.invalid', 'test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url) => {
      requests.push(new URL(url).searchParams);
      return Response.json(requests.length === 1 ? Array(1000).fill(lead) : []);
    } },
  });
  const { fetchLeads } = await load('services/leads-service.ts', {
    '@/lib/supabase': { supabase },
    '@/features/leads/site-attribution': site,
    '@/features/leads/acquisition-source': await load('features/leads/acquisition-source.ts'),
  });
  await fetchLeads({ source: site.LP_FILTER, status: 'new' });
  assert.deepEqual(requests.map(q => q.get('offset')), ['0', '1000']);
  for (const q of requests) {
    assert.equal(q.get('source'), 'eq.webhook');
    assert.equal(q.get('raw_payload->>source'), 'eq.site_web');
    assert.equal(q.get('raw_payload->>event_type'), 'in.(website_booking,website_contact)');
    assert.equal(q.get('raw_payload->>page_path'), 'eq./lp');
    assert.equal(q.get('status'), 'eq.new');
  }
  await fetchLeads({ source: 'acquisition:google_ads' });
  assert.equal(requests[2].has('raw_payload->>page_path'), false);
  assert.match(requests[2].get('or'), /acquisition_source.eq.google_ads/);
  assert.doesNotMatch(requests[2].get('or'), /website/);
  await fetchLeads({ source: 'acquisition:website' });
  assert.equal(requests[3].get('acquisition_source'), 'eq.website');
  assert.equal(requests[3].has('or'), false);
  await fetchLeads({ source: site.CLASSIC_FILTER });
  assert.equal(requests[4].get('source'), 'eq.webhook');
  assert.equal(requests[4].get('raw_payload->>source'), 'eq.site_web');
  assert.equal(requests[4].get('raw_payload->>event_type'), 'in.(website_booking,website_contact)');
  assert.deepEqual(requests[4].getAll('raw_payload->>page_path'), ['like./%', 'not.like.//%', 'neq./lp']);
});

test('le badge complète les quatre vues et la fiche, le filtre reste réservé à la liste', async () => {
  const page = await read('features/leads/leads-page.tsx');
  const modal = await read('features/dossier/dossier-modal.tsx');
  const badge = await read('features/leads/source-badge.tsx');
  assert.equal(page.match(/<SourceBadge [^>]+page=\{sitePage\(lead\)\}/g)?.length, 4);
  assert.match(modal, /<SourceBadge [^>]+page=\{sitePage\(lead\)\}/);
  assert.match(badge, /sitePageLabels\[page\]/);
  assert.match(page, /<SelectItem value=\{LP_FILTER\}>\{sitePageLabels.lp\}/);
  assert.match(page, /<SelectItem value=\{CLASSIC_FILTER\}>\{sitePageLabels.classic\}/);
  assert.doesNotMatch(page.slice(page.indexOf('function NewLeadDialog')), /LP_FILTER/);
});

test('Site web et Google Ads sont deux canaux indépendants sur les formulaires', async () => {
  const { displayAcquisitionSource, acquisitionSources, acquisitionSourceOptions } =
    await load('features/leads/acquisition-source.ts');
  for (const [channel, label] of [['website', 'Site web'], ['google_ads', 'Google Ads'], ['google', 'Google']]) {
    assert.ok(acquisitionSourceOptions.includes(channel));
    assert.equal(acquisitionSources[displayAcquisitionSource('webhook', channel)].label, label);
    assert.equal(displayAcquisitionSource('manual', channel), channel);
  }
  assert.equal(displayAcquisitionSource('webhook', null), null);
  assert.equal(displayAcquisitionSource('webhook', 'unknown'), 'unknown');
  assert.equal(displayAcquisitionSource('meta', null), 'meta');
});

test('la page est écrite sur la ligne sans survol et reste distincte du canal', async () => {
  const jsx = await import('react/jsx-runtime');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { SourceBadge } = await load('features/leads/source-badge.tsx', {
    'react/jsx-runtime': jsx,
    '@/components/ui/badge': { Badge: ({children}) => jsx.jsx('span', {children}) },
    '@/lib/utils': { cn: () => '' },
    './acquisition-source': await load('features/leads/acquisition-source.ts'),
    './site-attribution': site,
    './lead-shared': { sourceLabels: { webhook: 'Webhook' } },
  });
  const render = (page, acquisition) => renderToStaticMarkup(
    jsx.jsx(SourceBadge, {source: 'webhook', page, acquisition}),
  ).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.equal(render('lp', 'google_ads'), 'Google Ads Page /lp');
  assert.equal(render('classic', 'website'), 'Site web Site classique');
  assert.equal(render('unknown', 'google_ads'), 'Google Ads Page inconnue');
  assert.equal(render(null, 'google_ads'), 'Google Ads');
});
