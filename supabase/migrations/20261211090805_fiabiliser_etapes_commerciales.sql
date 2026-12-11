-- Onify reste une source d'enrichissement. Les événements réels du CRM
-- priment pour l'étape commerciale, sans confondre facturation et règlement.
create function public.etape_commerciale_depuis_pieces(
  p_workspace_id uuid, p_lead_id uuid, p_affaire_id uuid, p_case_id uuid
)
returns text
language sql stable
set search_path = ''
as $$
  with factures as (
    select bool_or(i.status = 'paid' or
      (coalesce(i.amount_paid, 0) >= i.amount_ttc and coalesce(i.remaining_amount, 0) <= 0)) as payee,
      count(*) > 0 as emise
    from public.invoices i
    where i.workspace_id = p_workspace_id
      and (i.affaire_id = p_affaire_id or i.case_id = p_case_id)
      and i.status in ('sent', 'paid', 'partial', 'overdue')
      and i.amount_ttc > 0
  )
  select case
    when f.payee then 'converted'
    when f.emise then 'payment_pending'
    when exists (
      select 1 from public.appointments a
      where a.workspace_id = p_workspace_id
        and (a.lead_id = p_lead_id or
          (a.lead_id is null and (a.affaire_id = p_affaire_id or a.case_id = p_case_id)))
        and a.type = 'intervention'
        and a.status in ('scheduled', 'confirmed')
        and a.end_time > now()
    ) then 'appointment_scheduled'
    when exists (
      select 1 from public.appointments a
      where a.workspace_id = p_workspace_id
        and (a.lead_id = p_lead_id or
          (a.lead_id is null and (a.affaire_id = p_affaire_id or a.case_id = p_case_id)))
        and a.type = 'intervention'
        and a.status = 'completed'
    ) then 'intervention_done'
    else null
  end
  from factures f;
$$;
revoke all on function public.etape_commerciale_depuis_pieces(uuid, uuid, uuid, uuid)
  from public, anon, authenticated;

-- L'ancien RPC de synchronisation reste inchangé pour les autres champs.
create function public.proteger_etape_commerciale_onify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  preuve text;
begin
  if old.status in ('lost', 'sav') then
    new.status := old.status;
    new.archived_at := old.archived_at;
    new.next_action_at := old.next_action_at;
  elsif new.status = 'sav' then
    return new;
  elsif old.status = 'converted' then
    new.status := old.status;
    new.archived_at := old.archived_at;
  else
    preuve := public.etape_commerciale_depuis_pieces(
      new.workspace_id, new.id, new.affaire_id, new.onify_case_id
    );
    if preuve in ('payment_pending', 'converted') then
      new.status := preuve;
      new.next_action_at := null;
    elsif new.status in ('payment_pending', 'converted', 'lost') then
      -- Onify peut aussi fournir une clôture financière ou une annulation explicite.
      return new;
    elsif old.status = 'payment_pending' then
      new.status := old.status;
    elsif preuve is not null then
      new.status := preuve;
      new.next_action_at := null;
    elsif old.status = 'intervention_done' then
      new.status := old.status;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.proteger_etape_commerciale_onify() from public, anon, authenticated;

create trigger leads_proteger_etape_commerciale_onify
before update of onify_synced_at on public.leads
for each row execute function public.proteger_etape_commerciale_onify();

-- Les déclencheurs existants fonctionnent dans la transaction de création
-- du RDV/de la facture, avec égalité de workspace et rattachement exact.
create or replace function public.avancer_lead_apres_rendez_vous()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.type is distinct from 'intervention' or (
    new.status is distinct from 'completed'
    and (new.status not in ('scheduled', 'confirmed') or new.end_time <= now())
  ) then
    return new;
  end if;

  with candidats as materialized (
    select l.id, public.etape_commerciale_depuis_pieces(
      l.workspace_id, l.id, l.affaire_id, l.onify_case_id
    ) as statut
    from public.leads l
    where l.workspace_id = new.workspace_id
      and (l.id = new.lead_id or (new.lead_id is null and
        (l.affaire_id = new.affaire_id or l.onify_case_id = new.case_id)))
  ), avances as (
    update public.leads l
    set status = c.statut, next_action_at = null, updated_at = now()
    from candidats c
    where l.id = c.id and c.statut is not null and l.status is distinct from c.statut
      and l.archived_at is null and l.status not in ('lost', 'sav', 'converted')
      and (l.status <> 'payment_pending' or c.statut = 'converted')
    returning l.id, l.workspace_id, l.contact_id, l.status
  )
  insert into public.notes (workspace_id, lead_id, contact_id, content)
  select a.workspace_id, a.id, a.contact_id,
    'Passage automatique a RDV pris : rendez-vous du '
    || to_char(new.start_time at time zone 'Europe/Paris', 'DD/MM/YYYY a HH24:MI')
    || ' synchronise avec l agenda.'
  from avances a
  where a.status = 'appointment_scheduled';

  return new;
end;
$$;

create or replace function public.avancer_lead_apres_facture()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is null or new.status not in ('sent', 'paid', 'partial', 'overdue')
    or coalesce(new.amount_ttc, 0) <= 0 then return new; end if;

  with candidats as materialized (
    select l.id, public.etape_commerciale_depuis_pieces(
      l.workspace_id, l.id, l.affaire_id, l.onify_case_id
    ) as statut
    from public.leads l
    where l.workspace_id = new.workspace_id
      and (l.affaire_id = new.affaire_id or l.onify_case_id = new.case_id)
  )
  update public.leads l
  set status = c.statut, next_action_at = null, updated_at = now()
  from candidats c
  where l.id = c.id and c.statut in ('payment_pending', 'converted')
    and l.archived_at is null and l.status not in ('lost', 'sav', 'converted')
    and l.status is distinct from c.statut;

  return new;
end;
$$;

drop trigger appointments_avance_lead on public.appointments;
create trigger appointments_avance_lead
after insert or update of lead_id, affaire_id, case_id, type, status, start_time, end_time
on public.appointments for each row execute function public.avancer_lead_apres_rendez_vous();

drop trigger invoices_avance_lead on public.invoices;
create trigger invoices_avance_lead
after insert or update of status, amount_ttc, amount_paid, remaining_amount, affaire_id, case_id
on public.invoices for each row execute function public.avancer_lead_apres_facture();

-- Reprise idempotente : aucune réouverture des dossiers perdus, en SAV,
-- archivés ou déjà clôturés, aucun rapprochement par nom ou numéro de client.
with reprise as materialized (
  select l.id, public.etape_commerciale_depuis_pieces(
    l.workspace_id, l.id, l.affaire_id, l.onify_case_id
  ) as statut
  from public.leads l
  where l.archived_at is null and l.status not in ('lost', 'sav', 'converted')
)
update public.leads l
set status = r.statut, next_action_at = null, updated_at = now()
from reprise r
where l.id = r.id and r.statut is not null and l.status is distinct from r.statut
  and l.archived_at is null and l.status not in ('lost', 'sav', 'converted')
  and (l.status <> 'payment_pending' or r.statut = 'converted');
