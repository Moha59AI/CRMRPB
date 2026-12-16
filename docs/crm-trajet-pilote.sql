-- CRM-native pilot. No production enrollment; the table below starts empty.
-- A grant is per CRM appointment and a bounded time window, never all day.
create table public.crm_trip_pilots (
  appointment_id uuid primary key references public.appointments(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  technician_id uuid not null references auth.users(id) on delete cascade,
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  check (closes_at > opens_at and closes_at <= opens_at + interval '2 hours')
);
create table public.crm_trip_state (
  appointment_id uuid primary key references public.crm_trip_pilots(appointment_id) on delete cascade,
  phase text not null check (phase in ('en_route','arrive')),
  eta_minutes smallint check (eta_minutes between 1 and 180),
  updated_at timestamptz not null default now()
);
create table public.crm_trip_position (
  appointment_id uuid primary key references public.crm_trip_pilots(appointment_id) on delete cascade,
  share_id uuid not null unique,
  latitude numeric(7,4) not null check (latitude between -90 and 90),
  longitude numeric(7,4) not null check (longitude between -180 and 180),
  seen_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '45 seconds')
);

alter table public.crm_trip_pilots enable row level security;
alter table public.crm_trip_state enable row level security;
alter table public.crm_trip_position enable row level security;
revoke all on public.crm_trip_pilots, public.crm_trip_state, public.crm_trip_position from public, anon, authenticated;
grant select on public.crm_trip_pilots, public.crm_trip_state, public.crm_trip_position to authenticated;
grant insert (appointment_id,phase,eta_minutes), update (phase,eta_minutes) on public.crm_trip_state to authenticated;
grant insert (appointment_id,share_id,latitude,longitude), update (latitude,longitude), delete on public.crm_trip_position to authenticated;

create policy crm_trip_pilot_reader on public.crm_trip_pilots for select to authenticated using (
  workspace_id = (select public.get_workspace_id())
  and exists (select 1 from public.workspaces w where w.id=crm_trip_pilots.workspace_id and w.est_zone_test)
  and (select auth.uid()) = (select public.utilisateur_effectif())
  and ((select public.mon_role()) in ('admin','manager') or
       ((select public.mon_role()) = 'technician' and technician_id = (select auth.uid())))
);
create policy crm_trip_state_reader on public.crm_trip_state for select to authenticated using (
  exists (select 1 from public.crm_trip_pilots p join public.appointments a on a.id = p.appointment_id
    where p.appointment_id = crm_trip_state.appointment_id and p.workspace_id = a.workspace_id
      and p.technician_id = a.assigned_user_id)
);

-- Invoker view: it does not bypass either appointments' or pilots' RLS.
create view public.crm_trip_writable with (security_invoker = true) as
select p.appointment_id, p.closes_at
from public.crm_trip_pilots p join public.appointments a on a.id=p.appointment_id
where p.technician_id=(select auth.uid()) and (select public.mon_role()) in ('technician','admin')
  and a.assigned_user_id=p.technician_id and a.workspace_id=p.workspace_id
  and a.type='intervention' and a.at_workshop is false
  and a.status in ('scheduled','confirmed') and now() >= p.opens_at and now() < p.closes_at;
revoke all on public.crm_trip_writable from public, anon, authenticated;
grant select on public.crm_trip_writable to authenticated;

create policy crm_trip_state_insert on public.crm_trip_state for insert to authenticated with check (
  appointment_id in (select appointment_id from public.crm_trip_writable)
);
create policy crm_trip_state_update on public.crm_trip_state for update to authenticated using (
  appointment_id in (select appointment_id from public.crm_trip_writable)
) with check (appointment_id in (select appointment_id from public.crm_trip_writable));

create policy crm_trip_position_reader on public.crm_trip_position for select to authenticated using (
  expires_at > now() and exists (
    select 1 from public.crm_trip_pilots p join public.appointments a on a.id = p.appointment_id
    join public.crm_trip_state s on s.appointment_id = a.id
    where a.id = crm_trip_position.appointment_id and p.workspace_id = a.workspace_id
      and p.technician_id = a.assigned_user_id and a.at_workshop is false
      and a.status in ('scheduled','confirmed') and s.phase = 'en_route'
      and now() >= p.opens_at and now() < p.closes_at
  )
);
create policy crm_trip_position_insert on public.crm_trip_position for insert to authenticated with check (
  appointment_id in (select appointment_id from public.crm_trip_writable)
  and exists (select 1 from public.crm_trip_state s where s.appointment_id=crm_trip_position.appointment_id and s.phase='en_route')
);
create policy crm_trip_position_update on public.crm_trip_position for update to authenticated using (
  expires_at > now() and appointment_id in (select appointment_id from public.crm_trip_writable)
) with check (
  appointment_id in (select appointment_id from public.crm_trip_writable)
  and exists (select 1 from public.crm_trip_state s where s.appointment_id=crm_trip_position.appointment_id and s.phase='en_route')
);
create policy crm_trip_position_delete on public.crm_trip_position for delete to authenticated using (
  exists (select 1 from public.crm_trip_pilots p where p.appointment_id=crm_trip_position.appointment_id and p.technician_id=(select auth.uid()))
);

create function public.crm_trip_stamp_state() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.phase = 'arrive' and new.phase <> old.phase then
    raise check_violation using message='Ce trajet est déjà terminé';
  end if;
  new.updated_at := pg_catalog.now();
  if new.phase = 'arrive' then new.eta_minutes := null; end if;
  return new;
end $$;
create trigger crm_trip_stamp_state before insert or update on public.crm_trip_state
for each row execute procedure public.crm_trip_stamp_state();

create function public.crm_trip_stamp_position() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare cutoff timestamptz;
begin
  select closes_at into cutoff from public.crm_trip_writable where appointment_id=new.appointment_id;
  if cutoff is null then raise insufficient_privilege using message='Trajet non ouvert'; end if;
  new.seen_at := pg_catalog.now();
  new.expires_at := least(cutoff, new.seen_at + interval '45 seconds');
  return new;
end $$;
create trigger crm_trip_stamp_position before insert or update on public.crm_trip_position
for each row execute procedure public.crm_trip_stamp_position();
revoke all on function public.crm_trip_stamp_state(), public.crm_trip_stamp_position() from public, anon, authenticated;

-- One last point only. Stale coordinates are inaccessible immediately and
-- removed by this job (no history table, no Realtime publication).
select cron.schedule('crm-trip-purge-position-v1','* * * * *',
  $job$delete from public.crm_trip_position where expires_at <= now()$job$);
