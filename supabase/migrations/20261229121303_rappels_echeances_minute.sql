-- Alerts for today's scheduled tasks must not be starved by the historical
-- workflow's LIMIT-before-dedup. Keep all other workflows and the historical
-- task branch unchanged. No writes to tasks, leads, appointments or finance.
-- One notification per task, exact due_at and recipient. Legacy same-day
-- alerts already emitted after that due_at also count as delivered.
create or replace function public.notifier_taches_echues_du_jour(p_workflow_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workflow public.workflows%rowtype;
  v_limit integer;
  v_count integer;
  v_now timestamptz := now();
  v_debut_jour timestamptz := date_trunc('day', v_now at time zone 'Europe/Paris') at time zone 'Europe/Paris';
  v_jour text := to_char(v_now at time zone 'Europe/Paris', 'YYYY-MM-DD');
begin
  select w.* into v_workflow
  from public.workflows w
  where w.id = p_workflow_id and w.enabled
    and w.flow_data ->> 'system_key' = 'task_overdue'
    and coalesce((w.flow_data ->> 'managed_alert')::boolean, false);
  if not found then return 0; end if;
  v_limit := least(greatest(coalesce((v_workflow.trigger_config ->> 'max_alerts')::integer, 15), 1), 50);

  with cibles as (
    select t.id as task_id, t.type, t.priority, t.title, t.due_at,
      l.id as lead_id, p.id as user_id,
      concat_ws(':', 'workflow', v_workflow.id::text, 'task', t.id::text,
        'due', extract(epoch from t.due_at)::text) as cle,
      concat_ws(':', 'workflow', v_workflow.id::text, 'task', t.id::text, v_jour) as cle_legacy
    from public.tasks t
    left join public.leads l on l.id = t.lead_id and l.workspace_id = t.workspace_id
    join public.profiles p on p.workspace_id = t.workspace_id
      and (
        p.id = coalesce(t.assigned_user_id, l.assigned_user_id)
        or (coalesce(t.assigned_user_id, l.assigned_user_id) is null
          and p.role in ('admin', 'manager', 'advisor'))
      )
    where t.workspace_id = v_workflow.workspace_id
      and t.status in ('pending', 'in_progress')
      and t.due_at is not null and t.due_at >= v_debut_jour and t.due_at <= v_now
  ), non_notifiees as (
    select c.*
    from cibles c
    where not exists (
      select 1 from public.notifications n
      where n.workspace_id = v_workflow.workspace_id and n.user_id = c.user_id
        and (n.dedup_key = c.cle
          or (n.dedup_key = c.cle_legacy and n.created_at >= c.due_at))
    )
  ), taches_limitees as (
    -- LIMIT après déduplication : une tâche déjà notifiée ne consomme aucun
    -- créneau et tous les destinataires restants d'une même tâche sont inclus.
    select n.task_id, n.type, n.priority, n.due_at
    from non_notifiees n
    group by n.task_id, n.type, n.priority, n.due_at
    order by case when n.type in ('call', 'follow_up') then 0 else 1 end,
      case n.priority when 'urgent' then 0 when 'high' then 1 else 2 end,
      n.due_at, n.task_id
    limit v_limit
  )
  insert into public.notifications (workspace_id, user_id, title, body, type, link, workflow_id, dedup_key)
  select v_workflow.workspace_id, n.user_id,
    case when n.type in ('call', 'follow_up') then 'Rappel à effectuer' else 'Tâche à traiter' end,
    n.title || ' · échéance ' || to_char(n.due_at at time zone 'Europe/Paris', 'DD/MM à HH24:MI'),
    'workflow', case when n.lead_id is not null then '/interventions/' || n.lead_id else '/relances' end,
    v_workflow.id, n.cle
  from non_notifiees n
  join taches_limitees t on t.task_id = n.task_id
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.notifier_taches_echues_du_jour(uuid) from public, anon, authenticated;

-- Called solely by pg_cron; the existing authenticated admin/manager
-- workflow endpoint retains its own original permission checks.
create or replace function public.controler_rappels_du_jour()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_total integer := 0;
begin
  for v_id in
    select w.id from public.workflows w
    where w.enabled and w.flow_data ->> 'system_key' = 'task_overdue'
      and coalesce((w.flow_data ->> 'managed_alert')::boolean, false)
  loop
    v_total := v_total + public.notifier_taches_echues_du_jour(v_id);
  end loop;
  return v_total;
end;
$$;

revoke all on function public.controler_rappels_du_jour() from public, anon, authenticated;

-- Exactly the current production engine, with only the task_overdue branch
-- split between the same-day notifier and its unchanged historical query.
create or replace function public.executer_workflows_alertes(
  p_workspace_id uuid default null,
  p_force_log boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_requested_workspace_id uuid := p_workspace_id;
  v_user_workspace_id uuid;
  v_role text;
  v_workflow record;
  v_entity record;
  v_sent integer;
  v_total_sent integer := 0;
  v_checked integer := 0;
  v_limit integer;
  v_key text;
  v_run_id uuid;
begin
  if auth.uid() is not null then
    select workspace_id, role
      into v_user_workspace_id, v_role
    from public.profiles
    where id = auth.uid();

    if v_user_workspace_id is null or v_role not in ('admin', 'manager') then
      raise exception 'Seuls un administrateur ou un responsable peuvent lancer ce controle.';
    end if;

    if v_requested_workspace_id is not null and v_requested_workspace_id <> v_user_workspace_id then
      raise exception 'Espace de travail non autorise.';
    end if;

    v_requested_workspace_id := v_user_workspace_id;
  end if;

  for v_workflow in
    select w.*
    from public.workflows w
    where w.enabled
      and coalesce((w.flow_data ->> 'managed_alert')::boolean, false)
      and (v_requested_workspace_id is null or w.workspace_id = v_requested_workspace_id)
    order by w.created_at
  loop
    v_checked := v_checked + 1;
    v_sent := 0;
    v_key := v_workflow.flow_data ->> 'system_key';
    v_limit := least(greatest(coalesce((v_workflow.trigger_config ->> 'max_alerts')::integer, 10), 1), 50);

    begin
      if v_key = 'lead_first_contact' then
        for v_entity in
          select
            l.id,
            l.assigned_user_id,
            nullif(trim(concat_ws(' ', l.first_name, l.last_name)), '') as lead_name,
            l.phone,
            l.city,
            l.arrive_le
          from public.leads l
          where l.workspace_id = v_workflow.workspace_id
            and l.archived_at is null
            and l.status in ('new', 'to_call', 'calling')
            and l.last_contacted_at is null
            and l.arrive_le <= now() - make_interval(hours => coalesce((v_workflow.trigger_config ->> 'delay_hours')::integer, 2))
          order by l.arrive_le
          limit v_limit
        loop
          v_sent := v_sent + public.creer_alerte_workflow(
            v_workflow.id,
            v_workflow.workspace_id,
            v_entity.assigned_user_id,
            array['admin', 'manager', 'advisor'],
            'Lead a rappeler maintenant',
            coalesce(v_entity.lead_name, 'Lead sans nom')
              || coalesce(' · ' || nullif(v_entity.city, ''), '')
              || coalesce(' · ' || nullif(v_entity.phone, ''), '')
              || ' · aucun premier contact depuis plus de 2 h.',
            '/interventions/' || v_entity.id,
            'lead',
            v_entity.id
          );
        end loop;

      elsif v_key = 'task_overdue' then
        -- Les échéances du jour ont leur propre sélection dédupliquée, également
        -- exécutée chaque minute. Le traitement historique reste inchangé.
        v_sent := v_sent + public.notifier_taches_echues_du_jour(v_workflow.id);
        for v_entity in
          select
            t.id,
            coalesce(t.assigned_user_id, l.assigned_user_id) as assigned_user_id,
            t.lead_id,
            t.title,
            t.priority,
            t.due_at
          from public.tasks t
          left join public.leads l on l.id = t.lead_id
          where t.workspace_id = v_workflow.workspace_id
            and t.status in ('pending', 'in_progress')
            and t.due_at is not null
            and t.due_at < (date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris')
          order by
            case t.priority when 'urgent' then 0 when 'high' then 1 else 2 end,
            t.due_at
          limit v_limit
        loop
          v_sent := v_sent + public.creer_alerte_workflow(
            v_workflow.id,
            v_workflow.workspace_id,
            v_entity.assigned_user_id,
            array['admin', 'manager', 'advisor'],
            case when v_entity.priority in ('urgent', 'high') then 'Tache prioritaire en retard' else 'Tache en retard' end,
            v_entity.title || ' · echeance ' || to_char(v_entity.due_at at time zone 'Europe/Paris', 'DD/MM a HH24:MI'),
            case when v_entity.lead_id is not null then '/interventions/' || v_entity.lead_id else '/relances' end,
            'task',
            v_entity.id
          );
        end loop;

      elsif v_key = 'documents_unopened' then
        for v_entity in
          select
            r.id,
            r.lead_id,
            l.assigned_user_id,
            nullif(trim(concat_ws(' ', l.first_name, l.last_name)), '') as lead_name,
            r.created_at
          from public.client_document_requests r
          join public.leads l on l.id = r.lead_id
          where r.workspace_id = v_workflow.workspace_id
            and r.status = 'open'
            and r.last_opened_at is null
            and r.created_at <= now() - make_interval(hours => coalesce((v_workflow.trigger_config ->> 'delay_hours')::integer, 24))
          order by r.created_at
          limit v_limit
        loop
          v_sent := v_sent + public.creer_alerte_workflow(
            v_workflow.id,
            v_workflow.workspace_id,
            v_entity.assigned_user_id,
            array['admin', 'manager', 'advisor'],
            'Documents : lien non consulte',
            coalesce(v_entity.lead_name, 'Client sans nom') || ' n a pas encore ouvert son espace documents.',
            '/interventions/' || v_entity.lead_id,
            'document_request',
            v_entity.id
          );
        end loop;

      elsif v_key = 'appointment_confirmation' then
        for v_entity in
          select a.id, a.lead_id, a.assigned_user_id, a.title, a.start_time
          from public.appointments a
          where a.workspace_id = v_workflow.workspace_id
            and a.status = 'scheduled'
            and a.start_time > now()
            and a.start_time <= now() + make_interval(hours => coalesce((v_workflow.trigger_config ->> 'delay_hours')::integer, 24))
          order by a.start_time
          limit v_limit
        loop
          v_sent := v_sent + public.creer_alerte_workflow(
            v_workflow.id,
            v_workflow.workspace_id,
            v_entity.assigned_user_id,
            array['admin', 'manager', 'advisor', 'technician'],
            'Rendez-vous a confirmer',
            v_entity.title || ' · ' || to_char(v_entity.start_time at time zone 'Europe/Paris', 'DD/MM a HH24:MI'),
            case when v_entity.lead_id is not null then '/interventions/' || v_entity.lead_id else '/calendar' end,
            'appointment',
            v_entity.id
          );
        end loop;

      elsif v_key = 'invoice_overdue' then
        select
          count(*)::integer as item_count,
          coalesce(sum(i.remaining_amount), 0)::numeric as amount_due
        into v_entity
        from public.invoices i
        where i.workspace_id = v_workflow.workspace_id
          and i.status in ('sent', 'partial', 'overdue')
          and i.due_date is not null
          and i.due_date < now()
          and i.remaining_amount > 0;

        if v_entity.item_count > 0 then
          v_sent := v_sent + public.creer_alerte_workflow(
            v_workflow.id,
            v_workflow.workspace_id,
            null,
            array['admin', 'manager', 'accountant'],
            v_entity.item_count || case when v_entity.item_count > 1 then ' factures en retard' else ' facture en retard' end,
            trim(to_char(v_entity.amount_due, 'FM999G999G990D00')) || ' EUR restent a encaisser ou rapprocher.',
            '/finance',
            'workspace_finance',
            v_workflow.workspace_id
          );
        end if;

      elsif v_key = 'gift_pending' then
        select
          count(*)::integer as item_count,
          min(g.created_at) as oldest_at
        into v_entity
        from public.gifts g
        where g.workspace_id = v_workflow.workspace_id
          and g.status in ('pending', 'ordered')
          and g.created_at <= now() - make_interval(days => coalesce((v_workflow.trigger_config ->> 'delay_days')::integer, 7));

        if v_entity.item_count > 0 then
          v_sent := v_sent + public.creer_alerte_workflow(
            v_workflow.id,
            v_workflow.workspace_id,
            null,
            array['admin', 'manager', 'accountant'],
            v_entity.item_count || case when v_entity.item_count > 1 then ' cadeaux ou virements en attente' else ' cadeau ou virement en attente' end,
            'Le plus ancien attend depuis le ' || to_char(v_entity.oldest_at at time zone 'Europe/Paris', 'DD/MM/YYYY') || '.',
            '/finance',
            'workspace_gifts',
            v_workflow.workspace_id
          );
        end if;
      end if;

      update public.workflows
      set success_count = coalesce(success_count, 0) + v_sent,
          last_run_at = now(),
          updated_at = now()
      where id = v_workflow.id;

      if v_sent > 0 or p_force_log then
        insert into public.workflow_runs (
          workspace_id, workflow_id, entity_type, entity_id, status,
          execution_log, started_at, completed_at
        )
        values (
          v_workflow.workspace_id,
          v_workflow.id,
          'batch',
          null,
          'success',
          jsonb_build_array(jsonb_build_object(
            'message', case when v_sent > 0 then v_sent || ' notification(s) creee(s)' else 'Aucune alerte a creer' end,
            'notifications_created', v_sent,
            'source', case when p_force_log then 'manual' else 'cron' end
          )),
          now(),
          now()
        )
        returning id into v_run_id;
      end if;

      v_total_sent := v_total_sent + v_sent;
    exception
      when others then
        update public.workflows
        set failure_count = coalesce(failure_count, 0) + 1,
            last_run_at = now(),
            updated_at = now()
        where id = v_workflow.id;

        insert into public.workflow_runs (
          workspace_id, workflow_id, entity_type, status,
          error_message, execution_log, started_at, completed_at
        )
        values (
          v_workflow.workspace_id,
          v_workflow.id,
          'batch',
          'failed',
          sqlerrm,
          jsonb_build_array(jsonb_build_object('message', 'Controle interrompu', 'error', sqlerrm)),
          now(),
          now()
        );
    end;
  end loop;

  return jsonb_build_object(
    'workflows_checked', v_checked,
    'notifications_created', v_total_sent,
    'checked_at', now()
  );
end;
$$;

-- Replace only this new named schedule; never modify workflow-alerts or any
-- other cron job. The existing unique index on (workspace_id,user_id,dedup_key)
-- makes simultaneous minute and original workflow calls idempotent.
do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname = 'rappels-echeances-minute' limit 1;
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
end;
$$;

select cron.schedule(
  'rappels-echeances-minute',
  '* * * * *',
  $cron$select public.controler_rappels_du_jour();$cron$
);
