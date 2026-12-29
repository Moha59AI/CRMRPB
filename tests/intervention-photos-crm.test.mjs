import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const service = await read('src/features/techniciens/photos-intervention-service.ts');
const view = await read('src/features/techniciens/photos-intervention.tsx');

const { code } = await transform(service.replace("import { supabase } from '@/lib/supabase';", 'const supabase = {};'), { loader: 'ts', format: 'esm' });
const { canReadPhotoAppointment, canUploadPhotoAppointment } = await import(`data:text/javascript,${encodeURIComponent(code)}`);

const appt = { id: 'rdv-test', workspace_id: 'workspace-test', lead_id: 'lead-test', case_id: null,
  assigned_user_id: 'tech-test', type: 'intervention', status: 'scheduled', start_time: '2026-12-29T10:00:00Z' };
const tech = { id: 'tech-test', workspace_id: 'workspace-test', role: 'technician' };
const staff = (role) => ({ id: 'staff-test', workspace_id: 'workspace-test', role });

test('les preuves photo restent propres au rendez-vous et aux rôles autorisés', () => {
  for (const actor of [tech, ...['admin', 'manager', 'advisor'].map(staff)]) {
    for (const at_workshop of [true, false]) {
      assert.equal(canReadPhotoAppointment({ ...appt, at_workshop }, actor), true);
      assert.equal(canUploadPhotoAppointment({ ...appt, at_workshop }, actor), true);
      assert.equal(canUploadPhotoAppointment({ ...appt, at_workshop, status: 'completed' }, actor), true);
    }
    assert.equal(canUploadPhotoAppointment({ ...appt, status: 'cancelled' }, actor), false);
    assert.equal(canUploadPhotoAppointment({ ...appt, status: 'no_show' }, actor), false);
    assert.equal(canReadPhotoAppointment({ ...appt, workspace_id: 'other' }, actor), false);
    assert.equal(canUploadPhotoAppointment({ ...appt, type: 'call' }, actor), false);
    assert.equal(canUploadPhotoAppointment({ ...appt, lead_id: null, case_id: null }, actor), false);
    assert.equal(canUploadPhotoAppointment({ ...appt, lead_id: null, case_id: 'case-test' }, actor), true);
  }
  for (const assigned_user_id of ['other-tech', null]) {
    assert.equal(canReadPhotoAppointment({ ...appt, assigned_user_id }, tech), true);
    assert.equal(canUploadPhotoAppointment({ ...appt, assigned_user_id }, tech), true);
    assert.equal(canUploadPhotoAppointment({ ...appt, assigned_user_id, status: 'cancelled' }, tech), false);
    assert.equal(canReadPhotoAppointment({ ...appt, assigned_user_id, workspace_id: 'other' }, tech), false);
  }
  assert.equal(canReadPhotoAppointment(appt, staff('accountant')), false);
  assert.equal(canUploadPhotoAppointment(appt, staff('accountant')), false);
  assert.equal(canReadPhotoAppointment(appt, staff('unknown')), false);
});

test('la collecte client n’est jamais assimilée aux preuves avant/après de la pose', () => {
  assert.match(service, /from\('intervention_photos'\)/);
  assert.match(service, /in\('kind', \['avant','apres','kilometrage'\]\)/);
  assert.match(service, /storage\.from\('intervention-photos'\)/);
  assert.match(view, /listPilotPhotos\(\[appointment.id\], actor.workspace_id\)/);
  assert.doesNotMatch(view, /client_document_requests|client_document_files|photo_windscreen/);
  assert.match(view, /capture="environment"/);
  assert.match(view, /accept="image\/\*" multiple/);
  assert.match(view, /photo\.storage_path\.startsWith/);
});

test('le rattachement exact est vérifié avant upload, sans modifier le statut ni Onify', async () => {
  assert.match(service, /eq\('workspace_id', actor.workspace_id\)\.eq\('id', appointmentId\)\.eq\('type', 'intervention'\)/);
  assert.match(service, /exact\.eq\('lead_id', expectedLeadId\)/);
  assert.match(service, /exact\.is\('lead_id', null\)\.eq\('case_id', expectedCaseId!\)/);
  assert.match(service, /canUploadPhotoAppointment\(data, actor\)/);
  assert.match(service, /from\('windscreen_cases'\)\.select\('id'\)\.eq\('workspace_id', workspaceId\)\.eq\('lead_id', dossierId\)/);
  assert.doesNotMatch(service, /\.update\(|crm_trip_state|updateAppointment|updateLead/);
  assert.doesNotMatch(view, /crm_trip_state|updateAppointment|updateLead|\.rpc\(/);
  const dossier = await read('src/features/dossier/dossier-contenu.tsx');
  const calendrier = await read('src/features/calendar/calendar-page.tsx');
  assert.match(dossier, /<PhotosInterventionFiche dossierId=\{lead.id\}/);
  assert.doesNotMatch(dossier, /dans_zone_test[\s\S]{0,80}<PhotosInterventionFiche/);
  assert.match(calendrier, /open && appointment.type === 'intervention' && <PhotosRendezVousPlanning/);
  assert.match(view, /!actorProfile \|\| impersonation \|\| !canReadPhotoAppointment/);
});

test('la migration bloque les chemins arbitraires et les objets sans métadonnées autorisées', async () => {
  const sql = await read('supabase/migrations/20261229063130_securiser_preuves_photo_intervention.sql');
  assert.match(sql, /check \(storage_path = workspace_id::text \|\| '\/' \|\| appointment_id::text \|\| '\/' \|\| id::text \|\| '\.jpg'\) not valid/);
  assert.match(sql, /a.workspace_id = intervention_photos.workspace_id/);
  assert.match(sql, /a_role\(array\['technician'\]\) and a.assigned_user_id = public.utilisateur_effectif\(\)/);
  assert.match(sql, /p.storage_path = storage.objects.name/);
  assert.match(sql, /p.taken_by = public.utilisateur_effectif\(\)/);
  assert.match(sql, /as restrictive for update to authenticated/);
  assert.doesNotMatch(sql, /delete from|update public.intervention_photos|security definer/i);
  assert.doesNotMatch(sql, /'accountant' /);
});

test('le compteur kilométrique possède sa catégorie distincte, sans mise à jour des kilomètres', async () => {
  const migration = await read('supabase/migrations/20261229063915_ajouter_photo_kilometrage.sql');
  const previous = await read('supabase/migrations/20261229063130_securiser_preuves_photo_intervention.sql');
  assert.match(view, /\['avant', 'apres', 'kilometrage'\]/);
  assert.match(view, /kilometrage: 'Kilométrage'/);
  assert.match(view, /photo.kind === kind/);
  assert.doesNotMatch(service, /\.update\(|updateAppointment|updateLead/);
  assert.match(migration, /check \(kind in \('avant', 'apres', 'autre', 'kilometrage'\)\)/);
  for (const [name, table] of [['insert_intervention_photos','public.intervention_photos'], ['deposer_intervention_photos','storage.objects']]) {
    const policy = previous.split('create policy ' + name + ' on ' + table)[1].split('\n\n')[0]
      .replace('\n  for insert to authenticated','').replace("('avant', 'apres')", "('avant', 'apres', 'kilometrage')");
    const next = migration.split('alter policy ' + name + ' on ' + table)[1].split('\n\n')[0].trim();
    assert.equal(next, policy.trim());
  }
  assert.doesNotMatch(migration, /delete from|update public.intervention_photos|security definer/i);
});

test('les preuves du planning partagé sont accessibles sans affectation, mais leur auteur et leur espace restent obligatoires', async () => {
  const migration = await read('supabase/migrations/20261229070110_partager_photos_equipe_techniciens.sql');
  const base = await read('supabase/migrations/20261229063130_securiser_preuves_photo_intervention.sql');
  const km = await read('supabase/migrations/20261229063915_ajouter_photo_kilometrage.sql');
  for (const [name, table, source] of [
    ['select_intervention_photos','public.intervention_photos',base],
    ['insert_intervention_photos','public.intervention_photos',km],
    ['delete_intervention_photos','public.intervention_photos',base],
    ['deposer_intervention_photos','storage.objects',km],
    ['retirer_intervention_photos','storage.objects',base],
  ]) {
    const anchor = (source === km ? 'alter' : 'create') + ' policy ' + name + ' on ' + table;
    const original = source.split(anchor)[1].split('\n\n')[0]
      .replace('\n  for select to authenticated','').replace('\n  for delete to authenticated','')
      .replace("(public.a_role(array['technician']) and a.assigned_user_id = public.utilisateur_effectif())", "public.a_role(array['technician'])");
    const updated = migration.split('alter policy ' + name + ' on ' + table)[1].split('\n\n')[0].trim();
    assert.equal(updated, original.trim());
  }
  assert.doesNotMatch(migration, /assigned_user_id|alter table|update public\.|delete from|security definer/i);
  const planning = await read('src/features/calendar/calendar-page.tsx');
  assert.match(planning, /peutModifier=\{!estTechnicien \|\| selectedAppt\?\.assigned_user_id === user\?\.id\}/);
  assert.match(planning, /peutEditer=\{!estTechnicien\}/);
  assert.match(planning, /peutSupprimer=\{!estTechnicien\}/);
});
