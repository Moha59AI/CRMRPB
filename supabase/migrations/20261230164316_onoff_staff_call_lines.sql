-- Additional staff lines are authorised for calls only. The existing owner
-- number and its SMS policy stay unchanged. Provision assignments separately.
create table public.onoff_call_lines (
  line text primary key check (line ~ '^33[1-9][0-9]{8}$'),
  installation_id uuid not null references public.onoff_settings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  starts_at timestamptz not null default now(),
  last_call timestamptz,
  last_sync timestamptz
);
create index onoff_call_lines_installation_idx on public.onoff_call_lines(installation_id);
create index onoff_call_lines_user_idx on public.onoff_call_lines(user_id);
alter table public.onoff_call_lines enable row level security;
revoke all on public.onoff_call_lines from public, anon, authenticated, service_role;
grant select on public.onoff_call_lines to service_role;
grant update(last_call,last_sync) on public.onoff_call_lines to service_role;

CREATE OR REPLACE FUNCTION public.onoff_ingest(p_installation uuid, p_events jsonb, p_source text)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
      where nullif(x->>'external_id','') is null
         or (x->>'line' is distinct from cfg.line and not exists (
           select 1 from public.onoff_call_lines a
           join public.profiles p on p.id=a.user_id and p.workspace_id=cfg.workspace_id
           where a.installation_id=cfg.id and a.line=x->>'line'
             and (x->>'created_at')::timestamptz >= a.starts_at
             and x->>'type' in ('call_inbound','call_outbound','call_missed','voicemail')
             and x->>'content' is null
         ))
    ) then raise exception 'Onoff batch rejected'; end if;

  with events as materialized (
    select * from jsonb_to_recordset(p_events) as e(
      line text, external_id text, phone text, type text, direction text, status text,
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
    status, content, subject, duration_seconds, created_at, user_id
  )
  select cfg.workspace_id, m.lead_id, m.contact_id, 'onoff', e.external_id, e.type,
    e.direction, e.status, e.content, e.subject, e.duration_seconds, e.created_at, p.id
    from events e left join matched m using (phone)
    left join public.onoff_call_lines a on a.installation_id=cfg.id and a.line=e.line and e.line<>cfg.line
    left join public.profiles p on p.id=a.user_id and p.workspace_id=cfg.workspace_id
  on conflict (workspace_id,provider,external_id) do nothing;
  get diagnostics imported = row_count;

  if p_source='api' then
    update public.onoff_settings set last_sync=clock_timestamp() where id=cfg.id;
  elsif p_events->0->>'type' in ('sms_inbound','sms_outbound') then
    update public.onoff_settings set last_sms=clock_timestamp() where id=cfg.id;
  else
    update public.onoff_settings set last_call=clock_timestamp() where id=cfg.id;
  end if;
  update public.onoff_call_lines l
    set last_call=case when p_source='webhook' then clock_timestamp() else last_call end,
        last_sync=case when p_source='api' then clock_timestamp() else last_sync end
    where l.installation_id=cfg.id and exists (
      select 1 from jsonb_array_elements(p_events) e where e->>'line'=l.line
    );
  return imported;
end;
$function$;
revoke all on function public.onoff_ingest(uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.onoff_ingest(uuid,jsonb,text) to service_role;
