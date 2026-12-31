-- Service-only ledger. No raw SMS, client number, document URL or provider secret.
create table public.onoff_document_dispatch (
  id uuid primary key,
  installation_id uuid not null references public.onoff_settings(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  target_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  dispatch_at timestamptz,
  token_hash text check (token_hash ~ '^[0-9a-f]{64}$'),
  state text not null default 'reserved'
    check (state in ('reserved','dispatching','submitted','unknown','confirmed','cancelled')),
  foreign key (target_id,installation_id) references public.onoff_contact_targets(id,installation_id)
);
create index on public.onoff_document_dispatch(installation_id,created_at desc);
create unique index on public.onoff_document_dispatch(installation_id,token_hash) where token_hash is not null;
alter table public.onoff_document_dispatch enable row level security;
revoke all on public.onoff_document_dispatch from public, anon, authenticated, service_role;
grant select,insert,update on public.onoff_document_dispatch to service_role;

-- Called only by the authenticated Edge Function. Repeat identity checks at the
-- last possible moment, after issuing the portal URL with the real user's JWT.
create function public.onoff_document_gate(
  p_action text, p_actor uuid, p_target uuid, p_lead uuid, p_phone text,
  p_attempt uuid, p_request uuid, p_hash text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  cfg record;
  client record;
  req record;
  missing text[];
  now_at timestamptz := clock_timestamp();
begin
  select s.id, s.workspace_id, t.line, t.member_ref, t.expected_email
    into cfg
    from public.onoff_settings s
    join public.onoff_contact_targets t on t.installation_id=s.id and t.enabled
    join public.onoff_call_lines a on a.installation_id=s.id and a.line=t.line and a.starts_at<=now_at
    join public.profiles u on u.workspace_id=s.workspace_id and u.id=p_actor
    where t.id=p_target and t.line ~ '^33[67][0-9]{8}$'
      and ((s.owner_id=u.id and u.role='admin')
        or (a.user_id=u.id and u.role in ('admin','manager','advisor')));
  if not found then return jsonb_build_object('error','line'); end if;
  if p_action='reserve' then
    perform pg_advisory_xact_lock(hashtextextended('doc-sms-'||cfg.id::text,0));
  end if;
  select l.id,public.onoff_contact_phone(l.phone) as phone
    into client from public.leads l
    where l.workspace_id=cfg.workspace_id and l.id=p_lead and l.archived_at is null
      and (l.contact_id is null or exists(select 1 from public.contacts c
        where c.id=l.contact_id and c.workspace_id=l.workspace_id and c.unsubscribed is not true));
  if not found or p_phone is null or client.phone is distinct from p_phone
      or p_phone !~ '^[+]33[67][0-9]{8}$' or p_phone='+'||cfg.line
    then return jsonb_build_object('error','phone'); end if;

  select r.id,r.status,r.expires_at,r.token_hash,r.revoked_at into req
    from public.client_document_requests r where r.workspace_id=cfg.workspace_id and r.lead_id=client.id
    order by r.created_at desc,r.id desc limit 1;
  if p_request is not null and p_request is distinct from req.id
    then return jsonb_build_object('error','changed'); end if;
  if p_hash is not null and (p_request is null or p_hash is distinct from req.token_hash
    or req.status<>'open' or req.revoked_at is not null or req.expires_at<=now_at)
    then return jsonb_build_object('error','expired'); end if;

  if p_action='preview' then
    -- Only standard document types are needed for the SMS. No personal names or free text.
    select array_agg(i.document_type order by i.created_at,i.id) into missing
      from public.client_document_items i where i.workspace_id=cfg.workspace_id
      and i.request_id=req.id and i.required and i.status not in ('validated','uploaded');
    return jsonb_build_object('installation',cfg.id,'line',cfg.line,'member',cfg.member_ref,
      'email',cfg.expected_email,'phone',client.phone,'request',req.id,'status',req.status,
      'expires',req.expires_at,'missing',coalesce(missing,'{}'::text[]));
  elsif p_action='reserve' then
    if p_attempt is null or p_request is distinct from req.id
      or req.status='revoked' or req.revoked_at is not null
      then return jsonb_build_object('error','changed'); end if;
    if exists (select 1 from public.onoff_document_dispatch d
        where d.id=p_attempt or (d.installation_id=cfg.id and (
          (d.lead_id=p_lead and d.created_at>now_at-interval '2 minutes')
          or (d.lead_id=p_lead and d.state in ('dispatching','unknown','submitted')
            and d.created_at>now_at-interval '30 minutes')
          or (p_hash is not null and d.token_hash=p_hash)
          or (d.state in ('reserved','dispatching') and d.created_at>now_at-interval '45 seconds')
        )))
      or (select count(*) from public.onoff_document_dispatch d
        where d.installation_id=cfg.id and d.created_at>now_at-interval '1 minute')>=5
      then return jsonb_build_object('error','recent'); end if;
    insert into public.onoff_document_dispatch(id,installation_id,lead_id,actor_id,target_id)
      values (p_attempt,cfg.id,p_lead,p_actor,p_target);
    return jsonb_build_object('ok',true);
  elsif p_action='bind' and p_hash is not null then
    update public.onoff_document_dispatch d set token_hash=p_hash,state='dispatching',dispatch_at=now_at
     where d.id=p_attempt and d.installation_id=cfg.id and d.target_id=p_target
       and d.actor_id=p_actor and d.lead_id=p_lead and d.state='reserved'
       and d.created_at>now_at-interval '45 seconds';
    if found then return jsonb_build_object('ok',true); end if;
  end if;
  return jsonb_build_object('error','changed');
end;
$$;
revoke all on function public.onoff_document_gate(text,uuid,uuid,uuid,text,uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.onoff_document_gate(text,uuid,uuid,uuid,text,uuid,uuid,text)
  to service_role;
