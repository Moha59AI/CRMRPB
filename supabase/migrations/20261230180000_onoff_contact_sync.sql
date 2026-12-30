-- New CRM requests only. No historical backfill and no direct provider call
-- inside a lead transaction. Secrets stay in Vault.
-- Per-company explicit recipient allowlist. No target is provisioned by this
-- migration, and at most the two user-authorized professional members may be
-- enabled (one per slot). Never infer a member from a name.
create table public.onoff_contact_targets (
  id uuid primary key default gen_random_uuid(),
  installation_id uuid not null references public.onoff_settings(id) on delete cascade,
  slot smallint not null check (slot in (1,2)),
  member_ref text not null check(length(member_ref) between 1 and 255),
  expected_email text not null check(expected_email=lower(trim(expected_email)) and length(expected_email) between 3 and 254),
  line text not null check(line ~ '^33[1-9][0-9]{8}$'),
  enabled boolean not null default false,
  unique(installation_id,slot),
  unique(installation_id,member_ref),
  unique(installation_id,expected_email),
  unique(id,installation_id)
);
alter table public.onoff_contact_targets enable row level security;
revoke all on public.onoff_contact_targets from public,anon,authenticated,service_role;
grant select on public.onoff_contact_targets to service_role;

-- A queued destination is immutable: transferring a number or changing a
-- member requires a newly verified destination, not retargeting old jobs.
create function public.onoff_guard_contact_target() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (new.id,new.installation_id,new.slot,new.member_ref,new.expected_email,new.line)
      is distinct from (old.id,old.installation_id,old.slot,old.member_ref,old.expected_email,old.line)
    then raise exception 'Onoff contact target identity is immutable'; end if;
  return new;
end
$$;
revoke all on function public.onoff_guard_contact_target() from public,anon,authenticated,service_role;
create trigger onoff_guard_contact_target before update on public.onoff_contact_targets
for each row execute function public.onoff_guard_contact_target();

create table public.onoff_contact_jobs (
  id uuid primary key default gen_random_uuid(),
  installation_id uuid not null references public.onoff_settings(id) on delete cascade,
  target_id uuid not null,
  lead_id uuid references public.leads(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  origin text not null default 'future' check (origin in ('future','history')),
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  state text not null default 'pending' check (state in ('pending','working','done','skipped','review')),
  attempts integer not null default 0,
  lease_token uuid,
  locked_until timestamptz,
  resolution text check (resolution in ('created','existing')),
  last_error text check (last_error in ('missing_identity','unavailable','lookup','uncertain','invalid')),
  foreign key(target_id,installation_id) references public.onoff_contact_targets(id,installation_id) on delete cascade,
  unique(target_id,lead_id),
  unique(target_id,contact_id),
  check ((origin='future' and lead_id is not null and contact_id is null)
      or (origin='history' and contact_id is not null and lead_id is null))
);
create index on public.onoff_contact_jobs(available_at,created_at)
  where state in ('pending','working');

-- Reserve the member/number before a POST, so a timeout or interrupted worker
-- cannot cause a second create. Lookup can reconcile an ambiguous response.
create table public.onoff_contact_attempts (
  installation_id uuid not null references public.onoff_settings(id) on delete cascade,
  member_ref text not null,
  phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  reserved_at timestamptz not null default now(),
  confirmed_at timestamptz,
  primary key(installation_id,member_ref,phone)
);
alter table public.onoff_contact_jobs enable row level security;
alter table public.onoff_contact_attempts enable row level security;
revoke all on public.onoff_contact_jobs,public.onoff_contact_attempts from public,anon,authenticated,service_role;
grant select,insert,update on public.onoff_contact_jobs,public.onoff_contact_attempts to service_role;
grant delete on public.onoff_contact_attempts to service_role;

-- Explicit opt-in; applying this migration alone does not export contacts.
alter table public.onoff_settings
  add column contact_sync_enabled boolean not null default false,
  add column contact_worker_enabled boolean not null default false;

create function public.onoff_contact_phone(p_phone text) returns text
language sql immutable set search_path = '' as $$
  with cleaned as (
    select regexp_replace(trim(coalesce(p_phone,'')), '[ .()/-]', '', 'g') as n
  ), normalized as (
    select case
      when n ~ '^0[1-9][0-9]{8}$' then '+33'||substr(n,2)
      when n ~ '^33[1-9][0-9]{8}$' then '+'||n
      when n ~ '^0033[1-9][0-9]{8}$' then '+'||substr(n,3)
      when n ~ '^\+330[1-9][0-9]{8}$' then '+33'||substr(n,5)
      when n ~ '^00[1-9][0-9]{6,14}$' then '+'||substr(n,3)
      else n end as n from cleaned
  )
  select case when n ~ '^\+[1-9][0-9]{6,14}$'
    and (n not like '+33%' or n ~ '^\+33[1-9][0-9]{8}$') then n end
  from normalized
$$;
revoke all on function public.onoff_contact_phone(text) from public,anon,authenticated;
grant execute on function public.onoff_contact_phone(text) to service_role;

-- Never create a provider entry from masked, malformed, or known fictional
-- numbers/identities. Unknown identity can be completed in CRM later.
create function public.onoff_contact_identity(p_phone text,p_first text,p_last text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(public.onoff_contact_phone(p_phone) is not null
    and concat_ws(' ',p_first,p_last) ~ '[[:alpha:]]'
    and concat_ws(' ',p_first,p_last) !~* '(^|[[:space:][:punct:]])(test|demo|démo|fictif)([[:space:][:punct:]]|$)'
    and public.onoff_contact_phone(p_phone) not like '+3363998%'
    and public.onoff_contact_phone(p_phone) !~ '^\+33([0-9])\1{8}$'
    and right(public.onoff_contact_phone(p_phone),9) not in
      ('123456789','987654321','612345678','712345678','612345670','600000000','700000000','300000000'),false)
$$;
revoke all on function public.onoff_contact_identity(text,text,text) from public,anon,authenticated;
grant execute on function public.onoff_contact_identity(text,text,text) to service_role;

-- Identify real incoming leads without depending on marketing attribution.
-- Historical imports are handled separately; known CRM demo seeds are excluded.
create function public.onoff_contact_eligible(p_source text,p_raw jsonb,p_meta text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_source,'') <> 'import'
    and coalesce(p_raw->>'source','') not in ('onify','demo','test')
    and coalesce(p_raw->>'import_source','') <> 'onify'
    and coalesce(p_raw->>'isTest','false') <> 'true'
    and coalesce(p_raw->>'test','false') <> 'true'
    and left(coalesce(p_meta,''),5) <> 'demo_'
$$;
revoke all on function public.onoff_contact_eligible(text,jsonb,text) from public,anon,authenticated;
grant execute on function public.onoff_contact_eligible(text,jsonb,text) to service_role;

-- Reuse the already configured server-only automation credential. A failed
-- wake is harmless: the cron below will pick up the committed queue.
create function public.onoff_contact_wake() returns void
language plpgsql security definer set search_path = '' as $$
declare project_url text; automation_key text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name='project_url' limit 1;
  select decrypted_secret into automation_key from vault.decrypted_secrets where name='meta_queue_api_key' limit 1;
  if project_url is null or automation_key is null then return; end if;
  perform net.http_post(
    url := rtrim(project_url,'/')||'/functions/v1/onoff-contact-sync',
    headers := jsonb_build_object('content-type','application/json','apikey',automation_key),
    body := '{}'::jsonb, timeout_milliseconds := 90000
  );
exception when others then
  raise warning 'Onoff contact worker wake unavailable';
end
$$;
revoke all on function public.onoff_contact_wake() from public,anon,authenticated,service_role;

create function public.onoff_enqueue_new_contact() returns trigger
language plpgsql security definer set search_path = '' as $$
declare installation uuid;
begin
  if new.archived_at is not null
    or not public.onoff_contact_eligible(new.source,new.raw_payload,new.meta_lead_id)
    then return new; end if;
  select s.id into installation
  from public.onoff_settings s
  join public.workspaces w on w.id=s.workspace_id and w.est_zone_test is false
  join public.profiles p on p.id=s.owner_id and p.workspace_id=s.workspace_id and p.role='admin'
  where s.workspace_id=new.workspace_id and s.contact_sync_enabled;
  if installation is null then return new; end if;
  insert into public.onoff_contact_jobs(installation_id,target_id,lead_id)
  select installation,t.id,new.id from public.onoff_contact_targets t
    where t.installation_id=installation and t.enabled
  on conflict do nothing;
  if found then perform public.onoff_contact_wake(); end if;
  return new;
exception when others then
  -- Lead reception is the primary workflow; no PII in application logs.
  raise warning 'Onoff contact enqueue failed';
  return new;
end
$$;
revoke all on function public.onoff_enqueue_new_contact() from public,anon,authenticated,service_role;
create trigger onoff_enqueue_new_contact after insert on public.leads
for each row execute function public.onoff_enqueue_new_contact();

-- Explicit historical import only: caller supplies the reviewed contact IDs,
-- in bounded batches. No scan/backfill is performed by installing this migration.
create function public.onoff_enqueue_history(p_installation uuid,p_target uuid,p_contact_ids uuid[]) returns integer
language plpgsql security invoker set search_path = '' as $$
declare imported integer;
begin
  if p_contact_ids is null or cardinality(p_contact_ids) not between 1 and 500 then
    raise exception 'Invalid history batch'; end if;
  insert into public.onoff_contact_jobs(installation_id,target_id,contact_id,origin)
  select s.id,t.id,c.id,'history'
    from public.onoff_settings s
    join public.workspaces w on w.id=s.workspace_id and w.est_zone_test is false
    join public.profiles p on p.id=s.owner_id and p.workspace_id=s.workspace_id and p.role='admin'
    join public.onoff_contact_targets t on t.installation_id=s.id and t.id=p_target and t.enabled
    join public.contacts c on c.workspace_id=s.workspace_id
    where s.id=p_installation and c.id=any(p_contact_ids)
      and public.onoff_contact_identity(c.phone,c.first_name,c.last_name)
  on conflict do nothing;
  get diagnostics imported=row_count;
  return imported;
end
$$;
revoke all on function public.onoff_enqueue_history(uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.onoff_enqueue_history(uuid,uuid,uuid[]) to service_role;

-- Claim one task globally at a time (worker caps each run by time and task count).
-- Expired leases are reclaimable; an interrupted POST remains reserved.
create function public.onoff_claim_contact() returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare j public.onoff_contact_jobs%rowtype; result jsonb;
begin
  if not pg_try_advisory_xact_lock(952405814) then return null; end if;
  if exists(select 1 from public.onoff_contact_jobs where state='working' and locked_until>now()) then return null; end if;
  select q.* into j
  from public.onoff_contact_jobs q
  join public.onoff_settings s on s.id=q.installation_id and s.contact_worker_enabled
  join public.onoff_contact_targets t on t.id=q.target_id and t.installation_id=s.id and t.enabled
  join public.workspaces w on w.id=s.workspace_id and w.est_zone_test is false
  join public.profiles p on p.id=s.owner_id and p.workspace_id=s.workspace_id and p.role='admin'
  where (q.state='pending' and q.available_at<=now() or q.state='working' and q.locked_until<=now())
  order by (q.origin='history'),q.available_at,q.created_at,q.target_id,q.id limit 1
  for update of q skip locked;
  if not found then return null; end if;
  update public.onoff_contact_jobs set state='working',lease_token=gen_random_uuid(),
    locked_until=now()+interval '5 minutes',attempts=attempts+1
  where id=j.id returning * into j;
  select jsonb_build_object('id',j.id,'lease',j.lease_token,'installation',s.id,'line',t.line,'targetMember',t.member_ref,'targetEmail',t.expected_email,
    'origin',j.origin,'firstName',nullif(trim(coalesce(l.first_name,c.first_name)),''),'lastName',nullif(trim(coalesce(l.last_name,c.last_name)),''),
    'phone',case when public.onoff_contact_identity(coalesce(l.phone,c.phone),coalesce(l.first_name,c.first_name),coalesce(l.last_name,c.last_name))
      then public.onoff_contact_phone(coalesce(l.phone,c.phone)) end,
    'active',l.id is not null or c.id is not null,
    'attempts',j.attempts,'ageSeconds',extract(epoch from now()-j.created_at))
    into result from public.onoff_settings s
    join public.onoff_contact_targets t on t.id=j.target_id and t.installation_id=s.id and t.enabled
    left join public.leads l on l.id=j.lead_id and l.workspace_id=s.workspace_id and l.archived_at is null
      and public.onoff_contact_eligible(l.source,l.raw_payload,l.meta_lead_id)
    left join public.contacts c on c.id=j.contact_id and c.workspace_id=s.workspace_id
    where s.id=j.installation_id;
  return result;
end
$$;
revoke all on function public.onoff_claim_contact() from public,anon,authenticated;
grant execute on function public.onoff_claim_contact() to service_role;

create function public.onoff_reserve_contact(p_job uuid,p_lease uuid,p_line text,p_member text,p_phone text) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare installation uuid;
begin
  if p_member is null or length(p_member) not between 1 and 255 then return false; end if;
  select q.installation_id into installation
  from public.onoff_contact_jobs q
  join public.onoff_settings s on s.id=q.installation_id and s.contact_worker_enabled
  join public.onoff_contact_targets t on t.id=q.target_id and t.installation_id=s.id and t.enabled
    and t.line=p_line and t.member_ref=p_member
  join public.workspaces w on w.id=s.workspace_id and w.est_zone_test is false
  join public.profiles p on p.id=s.owner_id and p.workspace_id=s.workspace_id and p.role='admin'
  left join public.leads l on l.id=q.lead_id and l.workspace_id=s.workspace_id and l.archived_at is null
    and public.onoff_contact_eligible(l.source,l.raw_payload,l.meta_lead_id)
  left join public.contacts c on c.id=q.contact_id and c.workspace_id=s.workspace_id
  where q.id=p_job and q.lease_token=p_lease and q.state='working' and q.locked_until>now()
    and public.onoff_contact_phone(coalesce(l.phone,c.phone))=p_phone
    and public.onoff_contact_identity(coalesce(l.phone,c.phone),coalesce(l.first_name,c.first_name),coalesce(l.last_name,c.last_name));
  if installation is null then return false; end if;
  insert into public.onoff_contact_attempts(installation_id,member_ref,phone)
  values(installation,p_member,p_phone) on conflict do nothing;
  return found;
end
$$;
revoke all on function public.onoff_reserve_contact(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.onoff_reserve_contact(uuid,uuid,text,text,text) to service_role;

-- A known successful lookup/create confirms reservations; a definite provider
-- rejection releases the reservation. Ambiguous failures never release it.
create function public.onoff_finish_contact(p_job uuid,p_lease uuid,p_result text,p_error text default null,
  p_member text default null,p_phone text default null,p_release boolean default false,p_resolution text default null) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare j public.onoff_contact_jobs%rowtype;
begin
  select * into j from public.onoff_contact_jobs
  where id=p_job and lease_token=p_lease and state='working' and locked_until>now() for update;
  if not found then return false; end if;
  if p_result not in ('done','skipped','pending','review') then raise exception 'Invalid outcome'; end if;
  if p_result='done' and p_member is not null and p_phone is not null then
    update public.onoff_contact_attempts set confirmed_at=now()
      where installation_id=j.installation_id and member_ref=p_member and phone=p_phone;
  elsif p_release and p_result='pending' then
    delete from public.onoff_contact_attempts where installation_id=j.installation_id
      and member_ref=p_member and phone=p_phone and confirmed_at is null;
  end if;
  update public.onoff_contact_jobs set state=p_result,lease_token=null,locked_until=null,
    last_error=p_error,resolution=p_resolution,available_at=now()+make_interval(mins=>least(60, power(2,least(j.attempts,6))::integer))
    where id=p_job;
  return true;
end
$$;
revoke all on function public.onoff_finish_contact(uuid,uuid,text,text,text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.onoff_finish_contact(uuid,uuid,text,text,text,text,boolean,text) to service_role;

-- Schedule only this worker; no change to lead routing or existing integrations.
select cron.schedule('onoff-contact-sync','* * * * *',$cron$
  select public.onoff_contact_wake()
  where exists(select 1 from public.onoff_contact_jobs q join public.onoff_settings s
    on s.id=q.installation_id and s.contact_worker_enabled
    join public.onoff_contact_targets t on t.id=q.target_id and t.installation_id=s.id and t.enabled
    where (q.state='pending' and q.available_at<=now()) or (q.state='working' and q.locked_until<=now()));
$cron$);
