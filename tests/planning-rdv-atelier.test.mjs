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
  const dialogue = await read('src/features/calendar/appointment-dialog.tsx');
  const fiche = await read('src/features/dossier/rendez-vous-fiche-panel.tsx');
  assert.match(dialogue, /if \(ficheIntervention\) donnees\.at_workshop = values\.type === 'intervention' && values\.at_workshop/);
  assert.match(dialogue, /ficheIntervention && form\.watch\('type'\) === 'intervention' && \(\s*<Controller[\s\S]*?name="at_workshop"/);
  assert.match(dialogue, /<Label htmlFor="rdv-en-atelier">RDV en atelier<\/Label>/);
  assert.match(fiche, /<Label htmlFor=\{id\}[^>]*>RDV en atelier<\/Label>/);
  assert.match(fiche, /invalidateQueries\(\{ queryKey: \['appointments'\] \}\)/);
  assert.doesNotMatch(calendrier, /ficheIntervention=|name="at_workshop"/);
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

test('la fiche ne propose que ses interventions planifiées et vérifie l’écriture', async () => {
  const service = await read('src/services/planning-service.ts');
  assert.match(service, /STATUTS_RDV_FICHE = \['scheduled', 'confirmed'\]/);
  assert.match(service, /interventionPlanifiee\(\)\.eq\('lead_id', leadId\)/);
  assert.match(service, /interventionPlanifiee\(\)\.is\('lead_id', null\)\.in\('case_id', idsDossiers\)/);
  assert.match(service, /update\(\{ at_workshop: atelier \}\)[\s\S]*?\.eq\('id', id\)\.eq\('type', 'intervention'\)/);
  assert.match(service, /if \(!data\) throw new Error\('Ce rendez-vous ne peut plus être modifié\.'\)/);
});

test('la case du résumé édite le même rendez-vous que la liste', async () => {
  const fiche = await read('src/features/dossier/rendez-vous-fiche-panel.tsx');
  assert.match(fiche, /\.find\(\(rdv\) => Date\.parse\(rdv\.start_time\) >= Date\.now\(\)\)/);
  assert.match(fiche, /rdvSuivant \? <div[\s\S]*?caseAtelier\(rdvSuivant,[\s\S]*?\)\}[\s\S]*?Pas de prochain rendez-vous/);
  assert.match(fiche, /caseAtelier\(rdv, idCase,/);
  assert.match(fiche, /checked=\{rdv\.at_workshop === true\} disabled=\{enregistrer\.isPending\}/);
  assert.match(fiche, /enregistrer\.mutate\(\{ id: rdv\.id, atelier: checked === true \}\)/);
  assert.match(fiche, /rdv\.id === id \? \{ \.\.\.rdv, at_workshop: atelier \} : rdv/);
});
