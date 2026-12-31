-- Recordings stay at Onoff. The browser only sees a status, never a provider URL.
alter table public.communications add column onoff_recording_status text
  check (onoff_recording_status in ('pending','ready','missing','expired'));
create index onoff_answered_by_date on public.communications(created_at)
  where provider='onoff' and status='answered' and type in ('call_inbound','call_outbound');

create index onoff_recording_contact_phone on public.contacts(workspace_id, public.onoff_contact_phone(phone));
create index onoff_recording_lead_phone on public.leads(workspace_id, public.onoff_contact_phone(phone)) where archived_at is null;

create table public.onoff_recordings (
  communication_id uuid primary key references public.communications(id) on delete cascade,
  binding jsonb not null,
  state text not null default 'pending' check(state in ('pending','ready','missing','expired')),
  reason text, checks integer not null default 0,
  next_check timestamptz default now(),
  lease uuid, lease_until timestamptz
);
create index onoff_recordings_due on public.onoff_recordings(next_check) where next_check is not null;
create table public.onoff_recording_tickets (
  digest bytea primary key, expires_at timestamptz not null
);
alter table public.onoff_recordings enable row level security;
alter table public.onoff_recording_tickets enable row level security;
revoke all on public.onoff_recordings, public.onoff_recording_tickets from public, anon, authenticated;
grant select,insert,update,delete on public.onoff_recordings, public.onoff_recording_tickets to service_role;

-- Resolve only business lines, preserving their assignment start date. A contact
-- can own several leads, in which case never guess a particular dossier.
create view public.onoff_recording_targets with (security_invoker = true) as
with calls as (
  select c.id, c.workspace_id, c.lead_id, c.contact_id, c.created_at, c.direction,
    substr(c.external_id,6) call_id, s.id installation, s.owner_id, c.user_id,
    public.onoff_contact_phone(substring(c.subject from ' · ([+0-9]+)$')) phone,
    case when c.user_id is null then s.line else (
      select min(a.line) from public.onoff_call_lines a
        join public.profiles p on p.id=a.user_id and p.workspace_id=s.workspace_id
      where a.installation_id=s.id and a.user_id=c.user_id and c.created_at>=a.starts_at
      having count(*)=1
    ) end as line
  from public.communications c
    join public.onoff_settings s on s.workspace_id=c.workspace_id
    join public.workspaces w on w.id=s.workspace_id and w.est_zone_test is false
  where c.provider='onoff' and c.status='answered' and c.type in ('call_inbound','call_outbound')
    and c.type='call_'||c.direction and c.external_id ~ '^call:[a-zA-Z0-9_-]{1,128}$'
    and c.created_at between now()-interval '6 months' and now()
), targets as (
  select b.*, coalesce(b.lead_id,case when l.hits=1 then l.ids[1] end) target_lead,
    coalesce(b.contact_id,k.ids[1]) target_contact
  from calls b
  cross join lateral (
    select count(*) hits, array_agg(c.id) ids, (array_agg(c.lead_id))[1] linked_lead
    from public.contacts c where c.workspace_id=b.workspace_id and public.onoff_contact_phone(c.phone)=b.phone
  ) k
  cross join lateral (
    select count(*) hits, array_agg(l.id) ids,
      bool_and(l.contact_id is not distinct from k.ids[1] or
        (l.contact_id is null and k.linked_lead=l.id)) coherent,
      count(*) filter(where l.contact_id is null and k.ids[1] is not null
        and k.linked_lead is distinct from l.id) conflicts
    from public.leads l where l.workspace_id=b.workspace_id and l.archived_at is null
      and public.onoff_contact_phone(l.phone)=b.phone
  ) l
  where b.line is not null and b.phone is not null and k.hits<=1
    and (b.contact_id is null or b.contact_id=k.ids[1])
    and (b.lead_id is null or b.lead_id=any(l.ids))
    and (l.hits=0 or (l.coherent is true and l.conflicts=0))
    and (l.hits<=1 or k.hits=1)
    and (k.linked_lead is null or l.hits=0 or k.linked_lead=any(l.ids))
    and (b.lead_id is null or k.linked_lead is null or b.lead_id=k.linked_lead)
)
select id, owner_id, workspace_id, target_lead, target_contact,
  jsonb_build_object('call_id',call_id,'installation',installation,'line',line,'phone',phone,
    'direction',direction,'started_at',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'staff',user_id,'lead',target_lead,'contact',target_contact) binding
from targets where target_lead is not null or target_contact is not null;
revoke all on public.onoff_recording_targets from public,anon,authenticated;
grant select on public.onoff_recording_targets to service_role;

-- Tickets are short lived and consumed by DELETE. No API credentials in pg_net.
create function public.onoff_recording_tick() returns void language plpgsql set search_path='' as $$
declare project_url text; ticket text;
begin
  if not pg_try_advisory_xact_lock(hashtext('onoff_recording_tick')) then return; end if;
  delete from public.onoff_recording_tickets where expires_at<=now();
  update public.onoff_recordings q set state='expired',next_check=null,lease=null,lease_until=null
    from public.communications c where c.id=q.communication_id
      and c.created_at<now()-interval '6 months' and q.state in ('pending','ready');

  -- A re-link or a changed number invalidates access, even before the next tick.
  delete from public.onoff_recordings q where q.state<>'expired' and not exists(
    select 1 from public.onoff_recording_targets t where t.id=q.communication_id
  );
  update public.communications c set onoff_recording_status=null where c.onoff_recording_status is not null
    and not exists(select 1 from public.onoff_recordings q where q.communication_id=c.id);
  insert into public.onoff_recordings as q (communication_id,binding)
    select id,binding from public.onoff_recording_targets
  on conflict (communication_id) do update set binding=excluded.binding,state='pending',
    reason=null,checks=0,next_check=now(),lease=null,lease_until=null
    where q.binding is distinct from excluded.binding;
  update public.communications c set onoff_recording_status=q.state
    from public.onoff_recordings q where c.id=q.communication_id and c.onoff_recording_status is distinct from q.state
      and (c.lead_id is not null or c.contact_id is not null);
  if not exists(select 1 from public.onoff_recordings where next_check<=now() and coalesce(lease_until,now())<=now())
      or exists(select 1 from public.onoff_recording_tickets) then return; end if;
  select decrypted_secret into project_url from vault.decrypted_secrets where name='project_url' limit 1;
  if project_url is null then return; end if;
  ticket:=encode(extensions.gen_random_bytes(32),'hex');
  insert into public.onoff_recording_tickets values (extensions.digest(ticket,'sha256'),now()+interval '90 seconds');
  perform net.http_post(url:=rtrim(project_url,'/')||'/functions/v1/onoff-recording-sync',
    headers:=jsonb_build_object('Content-Type','application/json','x-recording-ticket',ticket),
    body:='{}'::jsonb,timeout_milliseconds:=55000);
end $$;
revoke all on function public.onoff_recording_tick() from public,anon,authenticated,service_role;

create function public.onoff_recording_claim(p_ticket text) returns jsonb language plpgsql set search_path='' as $$
declare jobs jsonb;
begin
  delete from public.onoff_recording_tickets where digest=extensions.digest(p_ticket,'sha256') and expires_at>now();
  if not found then return null; end if;
  with due as (
    select q.communication_id from public.onoff_recordings q
      where q.next_check<=now() and coalesce(q.lease_until,now())<=now()
      order by q.next_check,q.communication_id limit 12 for update skip locked
  ), taken as (
    update public.onoff_recordings q set lease=gen_random_uuid(),lease_until=now()+interval '100 seconds'
      from due where q.communication_id=due.communication_id
      returning q.binding||jsonb_build_object('id',q.communication_id,'lease',q.lease) job
  ) select coalesce(jsonb_agg(job),'[]'::jsonb) into jobs from taken;
  return jobs;
end $$;

create function public.onoff_recording_finish(p_id uuid,p_lease uuid,p_reason text) returns boolean
language plpgsql set search_path='' as $$
declare job public.onoff_recordings%rowtype; t record; result text; retry_at timestamptz;
begin
  select * into job from public.onoff_recordings where communication_id=p_id and lease=p_lease and lease_until>now() for update;
  if not found or p_reason is null or p_reason !~ '^[a-z0-9_]{1,36}$' then return false; end if;
  perform 1 from public.communications where id=p_id for update;
  select * into t from public.onoff_recording_targets where id=p_id and binding=job.binding;
  if not found then
    delete from public.onoff_recordings where communication_id=p_id;
    update public.communications set onoff_recording_status=null where id=p_id;
    return false;
  end if;
  if p_reason='ready' then result:='ready';
  elsif p_reason like 'mismatch_%' then result:='missing';
  elsif p_reason in ('no_audio','log_404','audio_404') and
     now()>(job.binding->>'started_at')::timestamptz+interval '24 hours' then result:='missing';
  else
    result:=case when job.checks<4 then 'pending' else 'missing' end;
    retry_at:=now()+case job.checks when 0 then interval '2 minutes' when 1 then interval '5 minutes'
      when 2 then interval '15 minutes' when 3 then interval '1 hour' when 4 then interval '4 hours'
      when 5 then interval '18 hours' else interval '24 hours' end;
  end if;
  update public.onoff_recordings set state=result,checks=checks+1,next_check=retry_at,
    reason=p_reason,lease=null,lease_until=null where communication_id=p_id;
  update public.communications set onoff_recording_status=result,
    lead_id=case when result='ready' then coalesce(lead_id,t.target_lead) else lead_id end,
    contact_id=case when result='ready' then coalesce(contact_id,t.target_contact) else contact_id end
    where id=p_id;
  return true;
end $$;

create function public.onoff_recording_access(p_actor uuid,p_id uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('call_id',t.binding->>'call_id','installation',t.binding->>'installation')
    from public.onoff_recording_targets t
    join public.onoff_recordings q on q.communication_id=t.id and q.binding=t.binding and q.state='ready'
    join public.communications c on c.id=t.id and c.lead_id is not distinct from t.target_lead
      and c.contact_id is not distinct from t.target_contact
    join public.profiles p on p.id=t.owner_id and p.workspace_id=t.workspace_id and p.role='admin'
    where t.id=p_id and p.id=p_actor and not exists(
      select 1 from public.impersonation_sessions i where i.actor_user_id=p_actor and i.ended_at is null and i.expires_at>now()
    )
$$;
revoke all on function public.onoff_recording_claim(text),public.onoff_recording_finish(uuid,uuid,text),
  public.onoff_recording_access(uuid,uuid) from public,anon,authenticated;
grant execute on function public.onoff_recording_claim(text),public.onoff_recording_finish(uuid,uuid,text),
  public.onoff_recording_access(uuid,uuid) to service_role;
