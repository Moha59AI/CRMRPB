const { PGlite } = await import(process.env.PGLITE_MODULE ?? '@electric-sql/pglite');
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const db=new PGlite();
const ident=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [w,w2,t,t2,admin,advisor,other,ap,ap2,work,unassigned,closed]=[1,2,11,12,13,14,15,21,22,23,24,25].map(ident);
try{
await db.exec(`
create role authenticated;
create role anon;
create schema auth;
create schema cron;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $q$
 select nullif(current_setting('app.actor',true),'')::uuid
$q$;
create function cron.schedule(text,text,text) returns bigint language sql as $q$ select 1 $q$;
grant usage on schema auth to authenticated, anon;
create table public.workspaces (id uuid primary key, est_zone_test boolean not null);
create table public.profiles(id uuid primary key,workspace_id uuid not null,role text not null);
create table public.appointments(id uuid primary key,workspace_id uuid not null,assigned_user_id uuid,type text not null,at_workshop boolean not null,status text not null);
create function public.utilisateur_effectif() returns uuid language sql stable as $q$ select coalesce(nullif(current_setting('app.acting',true),'')::uuid, auth.uid()) $q$;
create function public.get_workspace_id() returns uuid language sql security definer stable as $q$ select workspace_id from public.profiles where id=auth.uid() $q$;
create function public.mon_role() returns text language sql security definer stable as $q$ select role from public.profiles where id=public.utilisateur_effectif() $q$;
alter table public.appointments enable row level security;
grant select on public.appointments, public.workspaces to authenticated;
create policy team on public.appointments for select to authenticated using (workspace_id=public.get_workspace_id());
insert into public.workspaces values ('${w}',true),('${w2}',false);
insert into auth.users values ('${t}'),('${t2}'),('${admin}'),('${advisor}'),('${other}');
insert into public.profiles values ('${t}','${w}','technician'),('${t2}','${w}','technician'),('${admin}','${w}','admin'),('${advisor}','${w}','advisor'),('${other}','${w2}','admin');
insert into public.appointments values
 ('${ap}','${w}','${t}','intervention',false,'confirmed'),
 ('${ap2}','${w}','${t2}','intervention',false,'scheduled'),
 ('${work}','${w}','${t}','intervention',true,'confirmed'),
 ('${unassigned}','${w}','${t}','intervention',false,'confirmed'),
 ('${closed}','${w}','${t}','intervention',false,'confirmed');`);
await db.exec(await fs.readFile(process.argv[2],'utf8'));
const withPhotos = Boolean(process.argv[3]);
if (withPhotos) await db.exec(await fs.readFile(process.argv[3],'utf8'));
await db.exec(`insert into public.crm_trip_pilots select id, workspace_id, assigned_user_id, now()-interval '10 minutes',
case when id='${closed}' then now()-interval '1 minute' else now()+interval '10 minutes' end
from public.appointments where id not in ('${unassigned}');`);
const role=(u,r='authenticated',acting='')=>db.exec(`reset role; set app.actor = '${u}'; set app.acting = '${acting}'; set role ${r};`);
const write=(i,phase='en_route')=>db.query("insert into public.crm_trip_state(appointment_id,phase,eta_minutes) values ($1,$2,12) returning phase",[i,phase]);
const pos=(i,seed)=>db.query("insert into public.crm_trip_position(appointment_id,share_id,latitude,longitude) values ($1,$2,50.6001,3.0511) returning expires_at",[i,ident(seed)]);
const positions=async()=>(await db.query('select appointment_id from public.crm_trip_position')).rows.length;
await role(t);
await assert.rejects(write(ap2));await assert.rejects(write(work));await assert.rejects(write(unassigned));await assert.rejects(write(closed));
await assert.rejects(pos(ap,50));
if (withPhotos) await assert.rejects(write(ap,'termine'));
assert.equal((await write(ap)).rows[0].phase,'en_route');
assert.equal((await pos(ap,50)).rows.length,1);
assert.equal((await db.query("update public.crm_trip_position set latitude=50.6002 where appointment_id=$1 returning expires_at",[ap])).rows.length,1);
await role(admin);assert.equal(await positions(),1);await assert.rejects(write(ap2));
await role(t2);assert.equal(await positions(),0);
await role(advisor);assert.equal(await positions(),0);
await role(other);assert.equal(await positions(),0);
await db.exec("reset role; update public.workspaces set est_zone_test = false where id='"+w+"';");
await role(admin);assert.equal(await positions(),0);
await db.exec("reset role; update public.workspaces set est_zone_test = true where id='"+w+"';");
await role(admin,'authenticated',t);assert.equal(await positions(),0);
await role('','anon');await assert.rejects(positions());
await role(t);assert.equal((await db.query('delete from public.crm_trip_position where share_id=$1 returning appointment_id',[ident(50)])).rows.length,1);
await role(admin);assert.equal(await positions(),0);
await role(t);await pos(ap,51);
await db.exec("reset role; alter table public.crm_trip_position disable trigger crm_trip_stamp_position; update public.crm_trip_position set expires_at=now()-interval '1 second'; alter table public.crm_trip_position enable trigger crm_trip_stamp_position;");
await role(admin);assert.equal(await positions(),0);
await db.exec('reset role; delete from public.crm_trip_position where expires_at <= now();');
await role(t);await pos(ap,52);
if (withPhotos) await assert.rejects(db.query("update public.crm_trip_state set phase='termine' where appointment_id=$1",[ap]));
assert.equal((await db.query("update public.crm_trip_state set phase='arrive' where appointment_id=$1 returning phase",[ap])).rows[0].phase,'arrive');
await assert.rejects(db.query("update public.crm_trip_state set phase='en_route' where appointment_id=$1",[ap]));
await role(admin);assert.equal(await positions(),0);
if (withPhotos) {
 await role(t);
 assert.equal((await db.query("update public.crm_trip_state set phase='termine' where appointment_id=$1 returning phase,eta_minutes",[ap])).rows[0].phase,'termine');
 await assert.rejects(pos(ap,53));
 await assert.rejects(db.query("update public.crm_trip_state set phase='arrive' where appointment_id=$1",[ap]));
 await role(advisor);
 assert.equal((await db.query('select phase from public.crm_trip_state')).rows.length,0);
 console.log('PASS: finish only after arrival; finished trips stay closed to location.');
}
console.log('PASS: consent window, assignment, no GPS before departure, roles, tenants, impersonation, anonymous, stop, expiry, and arrival.');
} finally { await db.close(); }
