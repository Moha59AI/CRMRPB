import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { transform } from 'esbuild';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const calendrier = await read('src/features/calendar/calendar-page.tsx');

test('la case reste liée uniquement aux interventions et est restaurée en édition', async () => {
  const predicate = calendrier.match(/function estRendezVousAtelier\([\s\S]*?\n\}/)?.[0];
  assert.ok(predicate);
  const { code } = await transform(`${predicate}\nexport { estRendezVousAtelier };`, { loader: 'ts', format: 'esm' });
  const { estRendezVousAtelier } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  assert.equal(estRendezVousAtelier({ type: 'intervention', at_workshop: true }), true);
  assert.equal(estRendezVousAtelier({ type: 'intervention', at_workshop: false }), false);
  assert.equal(estRendezVousAtelier({ type: 'intervention' }), false);
  assert.equal(estRendezVousAtelier({ type: 'call', at_workshop: true }), false);
  assert.match(calendrier, /at_workshop: estRendezVousAtelier\(appointment\)/);
  assert.match(calendrier, /at_workshop: estRendezVousAtelier\(values\)/);
  assert.match(calendrier, /form\.watch\('type'\) === 'intervention' && \(\s*<Controller[\s\S]*?name="at_workshop"/);
  assert.match(calendrier, /<Label htmlFor="rdv-en-atelier">RDV en atelier<\/Label>/);
  assert.match(calendrier, /peutEditer=\{!estTechnicien\}/);
});

test('la distinction est visible sans écraser les styles de statut', () => {
  assert.equal((calendrier.match(/estRendezVousAtelier\(appt\) && STYLE_RDV_ATELIER/g) ?? []).length, 3);
  assert.match(calendrier, /estRendezVousAtelier\(appt\) \? POINT_RDV_ATELIER : STATUS_POINT\[appt\.status\]/);
  assert.match(calendrier, /dayAppts\.filter\(estRendezVousAtelier\)/);
  assert.match(calendrier, /estRendezVousAtelier\(appointment\) && <PastilleAtelier/);
  assert.match(calendrier, /STATUS_STYLES\[appt\.status\]/);
  assert.match(calendrier, /PASTILLE_STATUT_RDV\[appt\.status\]/);
});

test('la migration est additive, sans reclassement ni changement des droits', async () => {
  const sql = await read('supabase/migrations/20261215171000_planning_rdv_atelier.sql');
  assert.match(sql, /add column if not exists at_workshop boolean not null default false/);
  assert.match(sql, /check \(not at_workshop or type is not distinct from 'intervention'\)/);
  assert.doesNotMatch(sql, /\b(update |delete from|create policy|drop policy)\b/i);
  const service = await read('src/services/planning-service.ts');
  assert.match(service, /\.from\('appointments'\)[\s\S]*?\.select\(\`\*, leads/);
});
