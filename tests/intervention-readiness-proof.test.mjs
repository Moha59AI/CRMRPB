import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
const read = p => readFile(new URL('../' + p, import.meta.url), 'utf8');
const { code } = await transform(await read('src/features/calendar/readiness-status.ts'), { loader: 'ts', format: 'esm' });
const { commandeLabel, receptionLabel, accordLabel, evidenceLabel, workStatusConflict } = await import('data:text/javascript,' + encodeURIComponent(code));

test('commande CRM ne confirme jamais réception', () => {
  assert.equal(commandeLabel(true), 'Commande cochée (CRM)');
  for (const v of [false, null, undefined]) assert.equal(commandeLabel(v), 'Commande non renseignée');
  assert.match(receptionLabel, /non vérifiée/);
});
test('seuls codes Onify explicites synchronisés sont affichés, conflits et absences restent inconnus', () => {
  const src = onify_work_status_code => ({ onify_work_status_code, onify_synced_at: '2026-12-30T12:00:00Z' });
  assert.equal(accordLabel(src('travaux_autorises')), 'Travaux autorisés (Onify)');
  assert.equal(accordLabel(src('travaux_en_attente')), 'Travaux en attente (Onify)');
  assert.equal(accordLabel(src('verif_bdg_en_cours')), 'BDG en vérification (Onify)');
  for (const v of [null, undefined, src('other'), {...src('travaux_autorises'), onify_synced_at:null}])
    assert.equal(accordLabel(v), 'Accord non vérifié');
  assert.equal(accordLabel(src('travaux_autorises'), true), 'Accord non vérifié');
});
test('photo connue et contrôle indisponible restent distincts', () => {
  assert.equal(evidenceLabel(0), 'Aucune photo enregistrée');
  assert.equal(evidenceLabel(2), 'Enregistrée(s) dans CRM');
  assert.equal(evidenceLabel(undefined), 'Non vérifié');
  assert.equal(evidenceLabel(2, true), 'Non vérifié');
});
test('preuve sans mutation, périmètre exact, pas de fusion de visites ou de droits', async () => {
  const view = await read('src/features/calendar/intervention-readiness.tsx');
  assert.match(view, /eq\('workspace_id', appointment.workspace_id\)\.eq\('id', appointment.case_id\)/);
  assert.match(view, /eq\('workspace_id', appointment.workspace_id\)\.eq\('id', appointment.lead_id\)/);
  assert.doesNotMatch(view, /\.update\(|\.insert\(|\.rpc\(/);
  assert.match(view, /onify_status_code, onify_work_status_code, onify_synced_at/);
  assert.match(view, /user\?\.id, profile\?\.id, appointment.id/);
  const photos = await read('src/features/techniciens/photos-intervention.tsx');
  assert.match(photos, /listPilotPhotos\(\[appointment.id\], actor.workspace_id\)/);
  assert.match(photos, /ni indexation Onify ni kilométrage numérique confirmés/);
  const finance = await read('src/features/finance/financial-dashboard-page.tsx');
  assert.match(finance, /Payée \(CRM\)/);
  assert.match(finance, /Crédit bancaire non vérifié/);
  const terrain = await read('src/features/interventions/intervention-carte-liste.tsx');
  assert.match(terrain, /lienItineraire/);
  assert.match(terrain, /aMoi && onTerminer && !terminee && !annulee/);
});

test('les preuves sans lien avec les travaux ne donnent jamais un feu vert', () => {
  const unrelated = { documents_complete: true, coverage_pending: true, atelier_progress: true, bl_received: true };
  assert.equal(accordLabel(unrelated), 'Accord non vérifié');
  assert.equal(commandeLabel(true), 'Commande cochée (CRM)');
  assert.match(receptionLabel, /non vérifiée/);
  const authorizationWithoutAmount = { onify_work_status_code: 'travaux_autorises', onify_synced_at: '2026-12-30T12:00:00Z' };
  assert.equal(accordLabel(authorizationWithoutAmount), 'Travaux autorisés (Onify)');
  assert.equal(accordLabel({ ...authorizationWithoutAmount, onify_work_status_code: 'annule', crm_status: 'scheduled' }), 'Accord non vérifié');
  const cancelled = { ...authorizationWithoutAmount, onify_status_code: 'annule', crm_status: 'scheduled' };
  const authorized = { ...authorizationWithoutAmount, onify_status_code: 'finalise' };
  assert.equal(accordLabel(cancelled), 'Dossier annulé (Onify) · Accord non vérifié');
  assert.equal(workStatusConflict(authorized, cancelled), true);
  assert.equal(workStatusConflict(cancelled, authorized), true);
  assert.equal(accordLabel(authorized, workStatusConflict(authorized, cancelled)), 'Accord non vérifié');
  assert.equal(workStatusConflict(authorized, authorized), false);
});
