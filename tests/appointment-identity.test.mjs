import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('le technicien ne déplace pas l’identité de son rendez-vous et ses preuves photo', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261229063422_protect_technician_appointment_identity.sql', import.meta.url), 'utf8');
  assert.match(sql, /security invoker/i);
  assert.match(sql, /if current_user = 'authenticated' and public\.a_role\(array\['technician'\]\)/i);
  assert.match(sql, /old\.workspace_id is distinct from public\.get_workspace_id\(\)/i);
  assert.match(sql, /old\.assigned_user_id is distinct from public\.utilisateur_effectif\(\)/i);
  const fields = ['id','workspace_id','assigned_user_id','lead_id','case_id','contact_id','affaire_id','type'];
  for (const field of fields) {
    assert.match(sql, new RegExp('new\\.' + field + '\\b'));
    assert.match(sql, new RegExp('old\\.' + field + '\\b'));
  }
  assert.match(sql, /errcode = '42501'/i);
  assert.match(sql, /create trigger appointments_zz_protect_technician_identity before update on public\.appointments/i);
  assert.doesNotMatch(sql, /new\.status|old\.status|new\.start_time|new\.end_time|new\.latitude|new\.longitude/i);
  assert.doesNotMatch(sql, /update public\.appointments|delete from|create policy|alter policy|drop policy/i);
});
