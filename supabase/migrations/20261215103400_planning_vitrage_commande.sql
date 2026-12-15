-- Un indicateur d'achat, indépendant de l'étape commerciale et de la pose.
alter table public.appointments
  add column if not exists glass_ordered boolean not null default false;

create or replace function public.notifier_commande_vitrage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.a_role(array['admin', 'manager', 'advisor'])
     or old.workspace_id is distinct from public.get_workspace_id()
     or new.workspace_id is distinct from old.workspace_id then
    raise exception 'Modification non autorisée.' using errcode = '42501';
  end if;
  if new.type <> 'intervention' or new.status not in ('scheduled', 'confirmed') then
    raise exception 'Seule une intervention à venir peut être modifiée.' using errcode = '22023';
  end if;

  insert into public.notifications (workspace_id, user_id, title, body, type, link)
  select new.workspace_id, p.id,
         case when new.glass_ordered then 'Pare-brise commandé'
              else 'Commande de pare-brise décochée' end,
         'Intervention du ' || pg_catalog.to_char(new.start_time at time zone 'Europe/Paris', 'DD/MM/YYYY à HH24:MI')
           || '. Consulter le planning.',
         'glass_ordered',
         '/calendar?jour=' || pg_catalog.to_char(new.start_time at time zone 'Europe/Paris', 'YYYY-MM-DD')
           || '&rdv=' || new.id::text
  from public.profiles p
  where p.workspace_id = new.workspace_id
    and (p.role in ('advisor', 'technician')
      or (p.id = new.assigned_user_id and p.role in ('admin', 'manager')))
    and p.id is distinct from public.utilisateur_effectif();
  return new;
end;
$$;

revoke all on function public.notifier_commande_vitrage() from public, anon, authenticated;

drop trigger if exists appointments_notifier_commande_vitrage on public.appointments;
create trigger appointments_notifier_commande_vitrage
after update of glass_ordered on public.appointments
for each row when (old.glass_ordered is distinct from new.glass_ordered)
execute function public.notifier_commande_vitrage();
