import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('la création demande le parrain uniquement pour la source Parrainage et efface sinon le lien', async () => {
  const page = await read('src/features/leads/leads-page.tsx');
  const dialog = page.slice(page.indexOf('function NewLeadDialog'));
  assert.match(dialog, /form\.acquisition_source === 'referral' && \(\s*<LeadReferrerField/);
  assert.match(dialog, /referrer_lead_id: form\.acquisition_source === 'referral' \? form\.referrer_lead_id : null/);
  assert.ok(dialog.indexOf('id="new-lead-source"') < dialog.indexOf('id="new-lead-referrer"'));
  assert.ok(dialog.indexOf('id="new-lead-referrer"') < dialog.indexOf('{/* Vehicle */}'));
});

test('la fiche se sert des mêmes suggestions et exclut le lead lui-même', async () => {
  const [detail, search] = await Promise.all([
    read('src/features/dossier/lead-overview-summary.tsx'),
    read('src/features/leads/lead-referrer-field.tsx'),
  ]);
  assert.match(detail, /excludeLeadId=\{lead.id\}/);
  assert.match(detail, /onUpdate\(\{ referrer_lead_id: value \}\)/);
  assert.match(search, /search\.length >= 2/);
  assert.match(search, /person\.vehicle_registration/);
  assert.match(search, /onChange\(result.id\)/);
});
