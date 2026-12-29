-- A technician can operate an assigned appointment, but must never move its
-- identity/evidence to another dossier or workspace. Keep existing staff and
-- trusted server/RPC writes intact, and do not restrict operational fields.
-- SECURITY INVOKER is essential: a direct PostgREST authenticated update
-- must be distinguished from an already-authorized SECURITY DEFINER RPC.
begin;
create or replace function public.protect_technician_appointment_identity()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if current_user = 'authenticated' and public.a_role(array['technician']) then
    if old.workspace_id is distinct from public.get_workspace_id()
       or old.assigned_user_id is distinct from public.utilisateur_effectif()
       or row(new.id,new.workspace_id,new.assigned_user_id,new.lead_id,new.case_id,new.contact_id,new.affaire_id,new.type)
          is distinct from
          row(old.id,old.workspace_id,old.assigned_user_id,old.lead_id,old.case_id,old.contact_id,old.affaire_id,old.type) then
      raise exception using errcode = '42501', message = 'Un technicien ne peut pas modifier le rattachement de son rendez-vous.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.protect_technician_appointment_identity() from public, anon, authenticated;
-- PostgreSQL executes BEFORE triggers in name order. Run after the existing
-- preparer_affaire_vitrage and updated_at triggers so their final NEW row is
-- checked too, including a recalculated affaire_id. Rejected writes roll back.
drop trigger if exists appointments_zz_protect_technician_identity on public.appointments;
create trigger appointments_zz_protect_technician_identity before update on public.appointments
for each row execute function public.protect_technician_appointment_identity();
commit;
