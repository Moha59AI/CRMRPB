import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('le profil direct ne peut plus changer son identité, son rôle ou son workspace', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261229063421_protect_profile_authority.sql', import.meta.url), 'utf8');
  assert.match(sql, /revoke update on table public\.profiles from public, anon, authenticated/i);
  assert.match(sql, /revoke update \(id, workspace_id, role, created_at\) on table public\.profiles from public, anon, authenticated/i);
  assert.match(sql, /grant update \(first_name, last_name, phone, avatar_url, updated_at\) on table public\.profiles to authenticated/i);
  assert.match(sql, /has_column_privilege\(r, 'public\.profiles', c, 'UPDATE'\)/i);
  assert.match(sql, /has_column_privilege\('service_role', 'public\.profiles', 'role', 'UPDATE'\)/i);
  assert.match(sql, /has_column_privilege\('service_role', 'public\.profiles', 'workspace_id', 'UPDATE'\)/i);
  assert.doesNotMatch(sql, /create policy|alter policy|drop policy|create (?:or replace )?function|update public\.profiles|delete from/i);
});
