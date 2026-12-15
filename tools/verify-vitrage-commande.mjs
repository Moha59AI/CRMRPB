import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { PGlite } = await import(process.argv[2] ?? '@electric-sql/pglite');
const db = new PGlite();
const id = (n) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const [ws, autre, chef, conseiller, tech, tech2, tiers, comptable, rdv, appel] =
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(id);
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql as
      'select nullif(current_setting(''app.uid'', true), '''')::uuid';
    create table profiles(id uuid primary key, workspace_id uuid not null, role text not null);
    create function public.utilisateur_effectif() returns uuid language sql as 'select auth.uid()';
    create function public.get_workspace_id() returns uuid language sql as
      'select workspace_id from public.profiles where id = auth.uid()';
    create function public.a_role(roles text[]) returns boolean language sql as
      'select exists(select 1 from public.profiles where id = auth.uid() and role = any(roles))';
    create table appointments(
      id uuid primary key, workspace_id uuid not null, assigned_user_id uuid,
      type text not null, status text not null, start_time timestamptz not null
    );
    create table notifications(
      workspace_id uuid, user_id uuid, title text, body text, type text, link text
    );
    insert into profiles values
      ('${chef}','${ws}','admin'), ('${conseiller}','${ws}','advisor'),
      ('${tech}','${ws}','technician'), ('${tech2}','${ws}','technician'),
      ('${tiers}','${autre}','technician'), ('${comptable}','${ws}','accountant');
    insert into appointments values
      ('${rdv}', '${ws}', '${tech}', 'intervention', 'confirmed', '2026-12-20 23:00:00+00'),
      ('${appel}', '${ws}', null, 'call', 'scheduled', '2026-12-21 10:00:00+00');
    select set_config('app.uid','${chef}',false);
  `);
  const migration = await readFile(new URL('../supabase/migrations/20261215103400_planning_vitrage_commande.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  const notices = async () => (await db.query('select * from notifications order by user_id')).rows;
  assert.equal((await notices()).length, 0, 'No alerts on migration');
  const set = (flag, target = rdv) => db.query('update appointments set glass_ordered=$1 where id=$2', [flag, target]);
  const actor = (who) => db.query("select set_config('app.uid',$1,false)", [who]);
  await set(true);
  const premiere = await notices();
  assert.deepEqual(premiere.map((n) => n.user_id), [conseiller, tech, tech2]);
  assert.ok(premiere.every((n) => n.workspace_id === ws && n.type === 'glass_ordered'
    && n.title === 'Pare-brise commandé' && n.link === '/calendar?jour=2026-12-21&rdv=' + rdv));
  await set(true);
  assert.equal((await notices()).length, 3, 'Same value is idempotent');
  await actor(tech);
  await assert.rejects(() => set(false), /non autorisée/);
  await actor(tiers);
  await assert.rejects(() => set(false), /non autorisée/);
  await actor(chef);
  await assert.rejects(() => set(true, appel), /Seule une intervention/);
  await set(false);
  const total = await notices();
  assert.equal(total.filter((n) => n.title === 'Commande de pare-brise décochée').length, 3);
  assert.deepEqual((await db.query('select status,glass_ordered from appointments where id=$1', [rdv])).rows,
    [{ status: 'confirmed', glass_ordered: false }]);
  console.log('Commande vitrage : case, notifications, correction, droits et absence de doublon vérifiés.');
} finally {
  await db.close();
}
