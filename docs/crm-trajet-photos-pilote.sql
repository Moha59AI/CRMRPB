-- Only the existing pilot table is changed. Its zone, time and assignment policies stay in force.
alter table public.crm_trip_state drop constraint crm_trip_state_phase_check;
alter table public.crm_trip_state add constraint crm_trip_state_phase_check
  check (phase in ('en_route','arrive','termine'));

create or replace function public.crm_trip_stamp_state() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (tg_op = 'INSERT' and new.phase <> 'en_route')
     or (tg_op = 'UPDATE' and not (
       (old.phase = 'en_route' and new.phase in ('en_route','arrive'))
       or (old.phase = 'arrive' and new.phase in ('arrive','termine'))
       or (old.phase = 'termine' and new.phase = 'termine')
     )) then
    raise check_violation using message='Étape de trajet invalide';
  end if;
  new.updated_at := pg_catalog.now();
  if new.phase <> 'en_route' then new.eta_minutes := null; end if;
  return new;
end $$;
