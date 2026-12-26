create schema if not exists rpb_babyphone;
revoke all on schema rpb_babyphone from public, anon, authenticated;
grant usage on schema rpb_babyphone to authenticated;
create table rpb_babyphone.session (
  id uuid primary key,
  baby uuid not null,
  parent uuid,
  offer jsonb not null,
  answer jsonb,
  baby_seen timestamptz not null default now(),
  parent_seen timestamptz,
  created_at timestamptz not null default now(),
  epoch integer not null default 1,
  restart boolean not null default false
);
alter table rpb_babyphone.session enable row level security;
revoke all on rpb_babyphone.session from public,anon,authenticated;

create function rpb_babyphone.signal(payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $body$
declare
  actor uuid := auth.uid();
  op text := payload->>'action';
  is_baby boolean := coalesce(payload->>'role'='baby',false);
  token uuid;
  room uuid;
  ver integer;
  sdp jsonb := payload->'sdp';
  rec rpb_babyphone.session%rowtype;
  fresh timestamptz := now()-interval '15 seconds';
  missing jsonb := jsonb_build_object('error','Session terminée ou indisponible.','status',404);
  forbidden jsonb := jsonb_build_object('error','Accès refusé.','status',403);
begin
  if actor is distinct from '53af8921-5180-4603-bd49-3cf070547d03'::uuid
    or not exists(select 1 from public.profiles p join public.workspaces w on p.workspace_id=w.id
      where p.id=actor and p.role='admin' and w.est_zone_test is false)
    or exists(select 1 from public.impersonation_sessions i where i.actor_user_id=actor and i.ended_at is null and i.expires_at>now())
    then return forbidden; end if;
  token := (payload->>'key')::uuid;
  room := (payload->>'room')::uuid;
  ver := (payload->>'epoch')::int;
  if token is null or octet_length(payload::text)>100000 then return forbidden; end if;
  if op in ('create','renew','answer') and
     (jsonb_typeof(sdp->'sdp') is distinct from 'string' or (sdp->>'type') is distinct from
       (case when op='answer' then 'answer' else 'offer' end)) then return forbidden; end if;
  if op='create' then
    delete from rpb_babyphone.session where created_at < now()-interval '12 hours' or baby_seen < now()-interval '30 minutes';
    insert into rpb_babyphone.session(id,baby,offer) values(room,token,sdp);
    return '{"ok":true}'::jsonb;
  elsif op='discover' then
    select * into rec from rpb_babyphone.session where baby_seen>fresh and created_at>now()-interval '12 hours'
      and (parent is null or parent=token or parent_seen<fresh) order by created_at desc limit 1;
    if not found then return jsonb_build_object('error','Ouvre le babyphone côté bébé. Si un autre parent vient de partir, attends 15 secondes.','status',404);end if;
    return jsonb_build_object('room',rec.id);
  end if;
  select * into rec from rpb_babyphone.session where id=room and created_at>now()-interval '12 hours' for update;
  if not found then return missing;end if;
  if op='join' then
    if rec.baby_seen<=fresh or (rec.parent is not null and rec.parent<>token and rec.parent_seen>=fresh) then
      return jsonb_build_object('error','Session occupée ou téléphone bébé hors ligne.','status',409);end if;
    update rpb_babyphone.session set parent=token,parent_seen=now(),answer=null,restart=rec.parent is not null where id=room;
    return jsonb_build_object('epoch',rec.epoch,'offer',case when rec.parent is null then rec.offer end);
  end if;
  if token is distinct from (case when is_baby then rec.baby else rec.parent end) then return forbidden;end if;
  if op='end' then
    if is_baby then delete from rpb_babyphone.session where id=room;
    else update rpb_babyphone.session set parent=gen_random_uuid(),parent_seen='epoch',answer=null where id=room;end if;
    return '{"ok":true}'::jsonb;
  elsif op='renew' and is_baby and rec.parent is not null and rec.epoch=ver then
    update rpb_babyphone.session set epoch=epoch+1,offer=sdp,answer=null,restart=false,baby_seen=now() where id=room;
    return jsonb_build_object('epoch',ver+1);
  elsif op='answer' and not is_baby then
    if rec.epoch=ver and not rec.restart then
      update rpb_babyphone.session set answer=sdp,parent_seen=now() where id=room;
      return '{"ok":true}'::jsonb;
    end if;
    return '{"ok":false}'::jsonb;
  elsif op='poll' then
    if is_baby then
      update rpb_babyphone.session set baby_seen=case when payload->>'mediaOk'='false' then least(baby_seen,fresh) else now() end where id=room;
    else
      if payload->>'reconnect'='true' and ver=rec.epoch then rec.restart:=true;end if;
      update rpb_babyphone.session set parent_seen=now(),restart=rec.restart where id=room;
    end if;
    return jsonb_build_object('epoch',rec.epoch,'restart',rec.restart,
      'peerOnline',coalesce((case when is_baby then rec.parent_seen else rec.baby_seen end)>now()-interval '12 seconds',false),
      'offer',case when not is_baby and not rec.restart and ver<>rec.epoch then rec.offer end,
      'answer',case when is_baby and not rec.restart then rec.answer end);
  end if;
  return jsonb_build_object('error','Session modifiée.','status',409);
end
$body$;
revoke all on function rpb_babyphone.signal(jsonb) from public,anon,authenticated;
grant execute on function rpb_babyphone.signal(jsonb) to authenticated;
create function public.rpb_babyphone_signal(payload jsonb) returns jsonb language sql security invoker set search_path=''
as 'select rpb_babyphone.signal(payload)';
revoke all on function public.rpb_babyphone_signal(jsonb) from public,anon,authenticated;
grant execute on function public.rpb_babyphone_signal(jsonb) to authenticated;
notify pgrst,'reload schema';
