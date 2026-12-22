import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createClient } from '@supabase/supabase-js';
import ts from 'typescript';

const read = (file) => readFile(new URL(`../src/${file}`, import.meta.url), 'utf8');

async function load(file, modules = {}) {
  const { outputText } = ts.transpileModule(await read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  runInNewContext(outputText, { exports, require: (name) => modules[name] });
  return exports;
}

const site = await load('features/leads/site-attribution.ts');
const payload = { source: 'site_web', event_type: 'website_booking', page_path: '/lp' };
const lead = { source: 'webhook', acquisition_source: 'google_ads', raw_payload: payload };

test('seuls les formulaires du site portant le chemin canonique /lp sont identifiés', () => {
  assert.equal(site.isLpLead(lead), true);
  assert.equal(site.isLpLead({ ...lead, raw_payload: { ...payload, event_type: 'website_contact' } }), true);
  for (const source of ['manual', 'import', 'meta', 'google_ads']) {
    assert.equal(site.isLpLead({ ...lead, source }), false);
  }
  for (const raw_payload of [
    null, {}, { source: 'site_web', event_type: 'website_booking', message: '/lp' },
    { ...payload, source: 'test_local_formulaires' }, { ...payload, event_type: 'website_pro_booking' },
    { ...payload, page_path: '/' }, { ...payload, page_path: '/lp-test' },
  ]) assert.equal(site.isLpLead({ ...lead, raw_payload }), false);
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
});

test('le badge complète les quatre vues et la fiche, le filtre reste réservé à la liste', async () => {
  const page = await read('features/leads/leads-page.tsx');
  const modal = await read('features/dossier/dossier-modal.tsx');
  const badge = await read('features/leads/source-badge.tsx');
  assert.equal(page.match(/<SourceBadge [^>]+fromLp=\{isLpLead\(lead\)\}/g)?.length, 4);
  assert.match(modal, /isLpLead\(lead\) && <SourceBadge [^>]+fromLp/);
  assert.match(badge, /fromLp && <span [^>]+>\{LP_PATH\}/);
  assert.match(page, /<SelectItem value=\{LP_FILTER\}>Site · \/lp/);
  assert.doesNotMatch(page.slice(page.indexOf('function NewLeadDialog')), /LP_FILTER/);
});
