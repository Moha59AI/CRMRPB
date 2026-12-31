-- The authenticated webhook passes only metadata and a SHA-256 digest.
-- This does not grant staff lines access to the regular SMS import path.
create function public.onoff_document_receipt(
  p_installation uuid, p_line text, p_phone text, p_external_id text,
  p_sent_at timestamptz, p_token_hash text
) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  v_workspace uuid;
  v_sender uuid;
  v_lead uuid;
  v_contact uuid;
  v_case uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_phone is null or p_phone !~ '^(0[67][0-9]{8}|[+][1-9][0-9]{6,14})$'
     or p_external_id is null or p_external_id !~ '^sms:[^[:cntrl:]]{1,255}$'
     or p_sent_at is null or not isfinite(p_sent_at) or p_sent_at > clock_timestamp() + interval '3 seconds'
  then return false; end if;

  -- Resolve the actor again in this installation at the event time.
  select cfg.workspace_id, p.id into v_workspace, v_sender
  from public.onoff_settings cfg
  left join public.onoff_call_lines a on a.installation_id = cfg.id
    and a.line = p_line and a.starts_at <= p_sent_at
  join public.profiles p on p.workspace_id = cfg.workspace_id
    and p.id = case when cfg.line = p_line then cfg.owner_id else a.user_id end
    and p.role in ('admin','manager','advisor')
  where cfg.id = p_installation and (cfg.line = p_line or a.line is not null);
  if not found then return false; end if;

  -- A phone number by itself is ambiguous. The unique hash selects the
  -- request and its lead, whose actual phone must match the SMS recipient.
  select l.id, c.id, wc.id into v_lead, v_contact, v_case
  from public.client_document_requests r
  join public.leads l on l.id = r.lead_id and l.workspace_id = r.workspace_id
  left join public.contacts c on c.id = l.contact_id and c.workspace_id = l.workspace_id
    and public.onoff_contact_phone(c.phone) = public.onoff_contact_phone(p_phone)
  left join public.windscreen_cases wc on wc.id = r.case_id
    and wc.workspace_id = r.workspace_id and wc.lead_id = l.id
  where r.workspace_id = v_workspace and r.token_hash = p_token_hash
    and r.status in ('open','complete') and r.revoked_at is null
    and r.created_at <= p_sent_at + interval '3 seconds' and p_sent_at < r.expires_at
    and (r.submitted_at is null or p_sent_at < r.submitted_at)
    and l.archived_at is null and public.onoff_contact_phone(l.phone) = public.onoff_contact_phone(p_phone)
  for update of r, l;
  if not found then return false; end if;

  -- Neither a shared number nor a matching portal URL alone permits
  -- importing staff messages. Require a dispatch for this exact sender.
  if not exists (
    select 1 from public.onoff_document_dispatch d
    join public.onoff_contact_targets t on t.id=d.target_id and t.installation_id=d.installation_id
    where d.installation_id=p_installation and d.token_hash=p_token_hash and d.lead_id=v_lead
      and t.line=p_line and d.state in ('dispatching','submitted','unknown')
      and d.dispatch_at<=p_sent_at+interval '3 seconds'
  ) and not exists (select 1 from public.onoff_settings s where s.id=p_installation and s.line=p_line)
    then return false; end if;

  -- The owner history import may have inserted this exact masked SMS
  -- first. Only promote such a row once. A replay cannot advance a lead.
  insert into public.communications as existing (
    workspace_id, lead_id, contact_id, case_id, user_id, provider, external_id,
    type, direction, status, content, subject, created_at
  ) values (
    v_workspace, v_lead, v_contact, v_case, v_sender, 'onoff', p_external_id,
    'sms_outbound', 'outbound', 'sent', '[Lien de dépôt de documents masqué]',
    'Onoff · Documents · ' || p_phone, p_sent_at
  )
  on conflict (workspace_id, provider, external_id) do update set
    lead_id = excluded.lead_id, contact_id = excluded.contact_id,
    case_id = excluded.case_id, user_id = excluded.user_id, subject = excluded.subject
  where existing.type = 'sms_outbound' and existing.direction = 'outbound'
    and existing.status = 'sent' and existing.created_at = excluded.created_at
    and existing.user_id is null and (existing.lead_id is null or existing.lead_id = v_lead)
    and existing.content = excluded.content and existing.subject = 'Onoff · SMS · ' || p_phone;
  if not found then return false; end if;

  update public.leads l set status = 'documents_requested', updated_at = now()
  where l.id = v_lead and l.workspace_id = v_workspace and l.archived_at is null
    and l.status in ('new','to_call','calling','nrp','interested')
    and not exists (
      select 1 from public.client_document_requests r
      where r.workspace_id = v_workspace and r.lead_id = v_lead and r.status = 'complete'
    );
  update public.onoff_document_dispatch d set state='confirmed'
    from public.onoff_contact_targets t
    where d.installation_id=p_installation and d.lead_id=v_lead and d.token_hash=p_token_hash
      and t.id=d.target_id and t.installation_id=p_installation and t.line=p_line
      and d.state in ('dispatching','submitted','unknown')
      and d.dispatch_at<=p_sent_at+interval '3 seconds';
  update public.onoff_settings set last_sms = clock_timestamp()
    where id = p_installation and line = p_line;
  return true;
end;
$$;

revoke all on function public.onoff_document_receipt(uuid,text,text,text,timestamptz,text)
  from public, anon, authenticated;
grant execute on function public.onoff_document_receipt(uuid,text,text,text,timestamptz,text)
  to service_role;
