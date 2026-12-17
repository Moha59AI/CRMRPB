-- Optional referral link, always pointing to a lead in the same workspace.
set local lock_timeout = '4s';

alter table public.leads
  add column referrer_lead_id uuid,
  add constraint leads_workspace_id_id_key unique (workspace_id, id),
  add constraint leads_referral_only_check check (
    referrer_lead_id is null or (
      referrer_lead_id <> id and acquisition_source is not distinct from 'referral'
    )
  ),
  add constraint leads_referrer_workspace_fkey foreign key (workspace_id, referrer_lead_id)
    references public.leads (workspace_id, id) on delete set null (referrer_lead_id);

create index leads_referrer_workspace_idx
  on public.leads (workspace_id, referrer_lead_id)
  where referrer_lead_id is not null;

create function public.search_lead_referrers(p_query text, p_exclude_lead_id uuid default null)
returns table (id uuid, first_name text, last_name text, vehicle_registration text)
language sql
stable
security invoker
set search_path = ''
as $$
  with normalized_query as (
    select
      translate(lower(trim(left(p_query, 100))), 'àâäçéèêëîïôöùûüÿñ', 'aaaceeeeiioouuuyn') as name_search,
      regexp_replace(upper(left(p_query, 100)), '[^A-Z0-9]', '', 'g') as plate_search
  ), candidates as (
    select l.id, l.first_name, l.last_name, l.vehicle_registration, l.arrive_le,
      coalesce(l.contact_id, l.id) as person_id,
      regexp_replace(upper(coalesce(l.vehicle_registration, '')), '[^A-Z0-9]', '', 'g') as plate,
      translate(lower(concat_ws(' ', l.first_name, l.last_name)), 'àâäçéèêëîïôöùûüÿñ', 'aaaceeeeiioouuuyn') as full_name,
      translate(lower(concat_ws(' ', l.last_name, l.first_name)), 'àâäçéèêëîïôöùûüÿñ', 'aaaceeeeiioouuuyn') as reverse_name
    from public.leads l
    where l.workspace_id = (select public.get_workspace_id())
      and l.id is distinct from p_exclude_lead_id
      and (nullif(trim(l.first_name), '') is not null or nullif(trim(l.last_name), '') is not null
        or nullif(trim(l.vehicle_registration), '') is not null)
  ), matches as (
    select c.*, case
      when length(q.plate_search) >= 2 and c.plate = q.plate_search then 0
      when starts_with(c.full_name, q.name_search) or starts_with(c.reverse_name, q.name_search)
        or (length(q.plate_search) >= 2 and starts_with(c.plate, q.plate_search)) then 1
      else 2 end as priority
    from candidates c cross join normalized_query q
    where length(q.name_search) >= 2
      and (strpos(c.full_name, q.name_search) > 0 or strpos(c.reverse_name, q.name_search) > 0
        or (length(q.plate_search) >= 2 and strpos(c.plate, q.plate_search) > 0))
  ), unique_matches as (
    select distinct on (m.person_id, m.plate) m.*
    from matches m
    order by m.person_id, m.plate, m.priority, m.arrive_le desc nulls last, m.id
  )
  select m.id, m.first_name, m.last_name, m.vehicle_registration
  from unique_matches m
  order by m.priority, m.arrive_le desc nulls last, m.id
  limit 8;
$$;

revoke all on function public.search_lead_referrers(text, uuid) from public, anon, authenticated;
grant execute on function public.search_lead_referrers(text, uuid) to authenticated;
notify pgrst, 'reload schema';
