-- Provision the professional line and its owner separately in each environment.
-- Only service-side functions can access these settings. Keys live in Vault.
create table public.onoff_settings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces(id) on delete cascade,
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  line text not null unique check (line ~ '^33[1-9][0-9]{8}$'),
  last_sms timestamptz,
  last_call timestamptz,
  last_sync timestamptz
);
alter table public.onoff_settings enable row level security;
revoke all on public.onoff_settings from public, anon, authenticated, service_role;
grant select on public.onoff_settings to service_role;
grant update (last_sms, last_call, last_sync) on public.onoff_settings to service_role;

-- A single insert deduplicates retries, concurrent deliveries and API backfills.
create function public.onoff_ingest(p_installation uuid, p_events jsonb, p_source text)
returns integer language plpgsql security invoker set search_path = ''
as $$
declare
  cfg public.onoff_settings%rowtype;
  imported integer;
begin
  select * into strict cfg from public.onoff_settings where id=p_installation;
  if p_source is null or p_source not in ('webhook','api') or p_events is null
    or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 1000
    or (p_source='webhook' and jsonb_array_length(p_events) <> 1)
    or exists (
      select 1 from jsonb_array_elements(p_events) x
      where x->>'line' is distinct from cfg.line or nullif(x->>'external_id','') is null
    ) then raise exception 'Onoff batch rejected'; end if;

  with events as materialized (
    select * from jsonb_to_recordset(p_events) as e(
      external_id text, phone text, type text, direction text, status text,
      content text, subject text, duration_seconds int, created_at timestamptz
    )
  ), phones as (
    select distinct phone from events where phone ~ '^0[1-9][0-9]{8}$'
  ), lead_matches as (
    select n.phone, count(*) as hits, (array_agg(l.id))[1] as lead_id,
           (array_agg(l.contact_id))[1] as linked_contact
    from phones n join public.leads l on l.workspace_id=cfg.workspace_id
      and l.archived_at is null and public.normaliser_telephone(l.phone)=n.phone
    group by n.phone
  ), contact_matches as (
    select n.phone, count(*) as hits, (array_agg(c.id))[1] as contact_id,
           (array_agg(c.lead_id))[1] as linked_lead
    from phones n join public.contacts c on c.workspace_id=cfg.workspace_id
      and public.normaliser_telephone(c.phone)=n.phone
    group by n.phone
  ), matched as (
    select n.phone, l.lead_id, c.contact_id
    from phones n
    left join lead_matches l using (phone)
    left join contact_matches c using (phone)
    where coalesce(l.hits,0) <= 1 and coalesce(c.hits,0) <= 1
      -- When both tables match, they must refer to the same person.
      and (l.lead_id is null or c.contact_id is null or
        ((l.linked_contact=c.contact_id or c.linked_lead=l.lead_id)
        and (l.linked_contact is null or l.linked_contact=c.contact_id)
        and (c.linked_lead is null or c.linked_lead=l.lead_id)))
  )
  insert into public.communications (
    workspace_id, lead_id, contact_id, provider, external_id, type, direction,
    status, content, subject, duration_seconds, created_at
  )
  select cfg.workspace_id, m.lead_id, m.contact_id, 'onoff', e.external_id, e.type,
    e.direction, e.status, e.content, e.subject, e.duration_seconds, e.created_at
    from events e left join matched m using (phone)
  on conflict (workspace_id,provider,external_id) do nothing;
  get diagnostics imported = row_count;

  if p_source='api' then
    update public.onoff_settings set last_sync=clock_timestamp() where id=cfg.id;
  elsif p_events->0->>'type' in ('sms_inbound','sms_outbound') then
    update public.onoff_settings set last_sms=clock_timestamp() where id=cfg.id;
  else
    update public.onoff_settings set last_call=clock_timestamp() where id=cfg.id;
  end if;
  return imported;
end;
$$;
revoke all on function public.onoff_ingest(uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.onoff_ingest(uuid,jsonb,text) to service_role;
