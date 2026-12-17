-- Comptage commercial distinct du planning et des affectations techniques.
create table public.commercial_objectifs (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  advisor_id uuid not null references public.profiles(id) on delete cascade,
  semaine integer not null check (semaine between 1 and 999),
  mois integer not null check (mois between 1 and 4000),
  primary key (workspace_id, advisor_id)
);
create table public.commercial_rdv_attributions (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  onify_id text not null check (length(onify_id) between 1 and 120),
  advisor_id uuid not null references public.profiles(id) on delete cascade,
  booked_on date,
  primary key (workspace_id, onify_id)
);
alter table public.commercial_objectifs enable row level security;
alter table public.commercial_rdv_attributions enable row level security;
revoke all on public.commercial_objectifs, public.commercial_rdv_attributions from public, anon, authenticated;
grant select, insert, update, delete on public.commercial_objectifs, public.commercial_rdv_attributions to authenticated;

create policy commercial_objectifs_lecture on public.commercial_objectifs for select to authenticated
using (workspace_id = (select public.get_workspace_id()) and
  (advisor_id = (select auth.uid()) or exists(select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')));
create policy commercial_objectifs_admin on public.commercial_objectifs for all to authenticated
using (workspace_id = (select public.get_workspace_id()) and exists(select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'))
with check (workspace_id = (select public.get_workspace_id())
  and exists(select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')
  and exists(select 1 from public.profiles p where p.id = commercial_objectifs.advisor_id and p.workspace_id = commercial_objectifs.workspace_id and p.role = 'advisor'));

create policy commercial_rdv_lecture on public.commercial_rdv_attributions for select to authenticated
using (workspace_id = (select public.get_workspace_id()) and
  (advisor_id = (select auth.uid()) or exists(select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')));
create policy commercial_rdv_admin on public.commercial_rdv_attributions for all to authenticated
using (workspace_id = (select public.get_workspace_id()) and exists(select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'))
with check (workspace_id = (select public.get_workspace_id())
  and exists(select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')
  and exists(select 1 from public.profiles p where p.id = commercial_rdv_attributions.advisor_id and p.workspace_id = commercial_rdv_attributions.workspace_id and p.role = 'advisor')
  and (booked_on is null or booked_on <= (now() at time zone 'Europe/Paris')::date)
  and (exists(select 1 from public.windscreen_cases c where c.workspace_id = commercial_rdv_attributions.workspace_id and c.onify_glass_case_id = commercial_rdv_attributions.onify_id)
       or exists(select 1 from public.leads l where l.workspace_id = commercial_rdv_attributions.workspace_id and l.onify_glass_case_id = commercial_rdv_attributions.onify_id)));

-- Attribution provisoire des RDV non pointés (configurable par l'administrateur).
create table public.commercial_rdv_defaut (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  advisor_id uuid not null references public.profiles(id) on delete cascade
);
alter table public.commercial_rdv_defaut enable row level security;
revoke all on public.commercial_rdv_defaut from public, anon, authenticated;
grant select,insert,update,delete on public.commercial_rdv_defaut to authenticated;
create policy commercial_defaut_lecture on public.commercial_rdv_defaut for select to authenticated
using (workspace_id=(select public.get_workspace_id()) and
  (advisor_id=(select auth.uid()) or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin')));
create policy commercial_defaut_admin on public.commercial_rdv_defaut for all to authenticated
using (workspace_id=(select public.get_workspace_id()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'))
with check (workspace_id=(select public.get_workspace_id()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin')
  and exists(select 1 from public.profiles p where p.id=commercial_rdv_defaut.advisor_id and p.workspace_id=commercial_rdv_defaut.workspace_id and p.role='advisor'));

-- RLS masque les attributions des collègues. Cette exception étroite,
-- hors API publique, ne donne au conseiller par défaut que les identifiants
-- de dossiers à exclure de son compte, jamais leur conseiller ou leurs notes.
create schema commercial_interne;
revoke all on schema commercial_interne from public,anon,authenticated;
grant usage on schema commercial_interne to authenticated;
create function commercial_interne.rdv_attribues_aux_collegues()
returns table(onify_id text)
language sql stable security definer set search_path = '' as $$
  select a.onify_id
  from public.commercial_rdv_attributions a
  join public.commercial_rdv_defaut d on d.workspace_id=a.workspace_id
  join public.profiles p on p.id=d.advisor_id and p.workspace_id=d.workspace_id
  where (select auth.uid()) is not null and p.id=(select auth.uid()) and p.role='advisor'
    and a.advisor_id<>p.id;
$$;
revoke all on function commercial_interne.rdv_attribues_aux_collegues() from public,anon,authenticated;
grant execute on function commercial_interne.rdv_attribues_aux_collegues() to authenticated;

create or replace function public.accueil_commercial(p_advisor uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
with acteur as (
  select p.workspace_id, p.role::text as role, case when p.role = 'advisor' then p.id else p_advisor end as cible
  from public.profiles p
  where p.id = (select auth.uid()) and p.workspace_id = (select public.get_workspace_id())
    and p.role in ('admin','advisor')
    and (p.role = 'advisor' or p_advisor is null or exists(select 1 from public.profiles c where c.id=p_advisor and c.workspace_id=p.workspace_id and c.role='advisor'))
), horloge as (
  select (now() at time zone 'Europe/Paris')::date today,
    date_trunc('week', now() at time zone 'Europe/Paris')::date semaine,
    date_trunc('month', now() at time zone 'Europe/Paris')::date mois
), equipe as (
  select p.id, trim(concat_ws(' ',p.first_name,p.last_name)) nom,
    coalesce(g.semaine,17) semaine, coalesce(g.mois,68) mois
  from public.profiles p join acteur x on x.workspace_id=p.workspace_id
  left join public.commercial_objectifs g on g.workspace_id=p.workspace_id and g.advisor_id=p.id
  where p.role='advisor' and (x.role='admin' or p.id=x.cible)
), leads_visibles as (
  select l.id, l.workspace_id, l.assigned_user_id, l.status, l.archived_at, l.arrive_le, l.next_action_at,
    l.phone, l.last_contacted_at, l.attempt_count, l.updated_at,
    trim(concat_ws(' ', l.first_name,l.last_name)) nom,
    trim(concat_ws(' ',l.vehicle_make,l.vehicle_model)) vehicule,
    coalesce(l.acquisition_source, case when l.source in ('meta','google_ads') then l.source::text end,'unknown') source,
    l.onify_glass_case_id onify_id
  from public.leads l join acteur x on x.workspace_id=l.workspace_id
  where l.duplicate_flagged is not true and (x.cible is null or l.assigned_user_id=x.cible or l.assigned_user_id is null)
), en_attente as (
  select l.*, case
    when l.next_action_at<=now() and l.status in ('new','to_call','calling','nrp','interested') then 'rappel'
    when l.last_contacted_at is null and coalesce(l.attempt_count,0)=0 and l.status in ('new','to_call','calling')
       and (l.next_action_at is null or l.next_action_at<=now()) then 'nouveau'
    when l.status='documents_received' then 'planifier'
    when l.status='documents_requested' and
      (l.next_action_at<=now() or (l.next_action_at is null and l.updated_at<now()-interval '24 hours')) then 'documents'
    end groupe
  from leads_visibles l where l.archived_at is null
), file_classee as (
  select e.*, row_number() over(partition by groupe order by
    case when groupe='rappel' then next_action_at end asc nulls last,
    case when groupe='nouveau' then arrive_le end desc nulls last,
    updated_at asc,id) rang, count(*) over(partition by groupe) taille
  from en_attente e where groupe is not null
), file as (
  select f.id, f.nom, f.vehicule, f.source, f.telephone, f.onify_id, f.groupe, f.rang, f.taille, f.next_action_at,
    left(regexp_replace(n.content,'[[:space:]]+',' ','g'),160) note
  from (
    select id,workspace_id,nom,vehicule,source,phone telephone,onify_id,groupe,rang,taille,next_action_at
    from file_classee where rang<=30
  ) f left join lateral (
    select z.content from public.notes z where z.workspace_id=f.workspace_id and z.lead_id=f.id
    order by z.created_at desc,z.id desc limit 1
  ) n on true
), agenda as (
  select a.id, a.start_time,a.created_at, a.status::text statut_rdv, x.cible, x.role, a.workspace_id,
    coalesce(c.onify_glass_case_id,l.onify_glass_case_id) onify_id,
    l.id lead_id, l.assigned_user_id, trim(concat_ws(' ',l.first_name,l.last_name)) nom,
    trim(concat_ws(' ',coalesce(l.vehicle_make,a.vehicle_make),coalesce(l.vehicle_model,a.vehicle_model))) vehicule,
    coalesce(l.acquisition_source,case when l.source in ('meta','google_ads') then l.source::text end,'unknown') source,
    coalesce(c.onify_status_code,l.onify_status_code,'') statut_onify,
    (a.status='completed' or l.status='intervention_done' or c.status='intervention_done') pose_confirmee
  from public.appointments a join acteur x on x.workspace_id=a.workspace_id
  left join public.windscreen_cases ca on ca.id=a.case_id and ca.workspace_id=a.workspace_id
  left join public.leads l on l.id=coalesce(a.lead_id,ca.lead_id) and l.workspace_id=a.workspace_id
  left join public.windscreen_cases c on c.id=coalesce(ca.id,l.onify_case_id) and c.workspace_id=a.workspace_id
  where a.type='intervention' and l.duplicate_flagged is not true
), agenda_onify as (
  select a.*, min(a.created_at) over(partition by a.onify_id) premier_rdv
  from agenda a where a.onify_id is not null and a.onify_id<>''
), rdv_uniques as (
  select distinct on (a.onify_id) a.*
  from agenda_onify a
  where a.statut_rdv in ('scheduled','confirmed','completed') and a.statut_onify not in ('annule','annulé','cancelled')
  order by a.onify_id, (a.statut_rdv='completed') desc, a.start_time desc,a.id
), rdv_collegues as (
  select onify_id from commercial_interne.rdv_attribues_aux_collegues()
), rdv_retenus as (
  select r.onify_id, r.lead_id, r.nom, r.vehicule, r.source, r.start_time,
    coalesce(g.booked_on,(r.premier_rdv at time zone 'Europe/Paris')::date) booked_on,
    coalesce(g.advisor_id,d.advisor_id) advisor_id,
    (g.advisor_id is null and d.advisor_id is not null) par_defaut,
    case when r.pose_confirmee is true and r.start_time<=now() then (r.start_time at time zone 'Europe/Paris')::date end pose_on
  from rdv_uniques r
  left join public.commercial_rdv_attributions g on g.workspace_id=r.workspace_id and g.onify_id=r.onify_id
  left join public.commercial_rdv_defaut d on d.workspace_id=r.workspace_id
  where r.role='admin' or (coalesce(g.advisor_id,d.advisor_id)=r.cible
    and not exists(select 1 from rdv_collegues ec where ec.onify_id=r.onify_id))
), periodes as (
  select 'semaine' periode,semaine debut,today from horloge
  union all select 'mois',mois,today from horloge
), indicateurs as (
  select p.periode,
    (select count(*) from leads_visibles l where (act.cible is null or l.assigned_user_id=act.cible)
      and (l.arrive_le at time zone 'Europe/Paris')::date between p.debut and p.today) recus,
    (select count(distinct lc.lead_id) from public.communications lc join leads_visibles l on l.id=lc.lead_id
      where lc.workspace_id=act.workspace_id and lc.type in ('call_outbound','call_inbound') and lc.status='answered'
        and lc.duration_seconds>0 and lc.user_id is not null and (act.cible is null or lc.user_id=act.cible)
        and (lc.created_at at time zone 'Europe/Paris')::date between p.debut and p.today) joints,
    (select count(*) from rdv_retenus r where r.advisor_id is not null and (act.cible is null or r.advisor_id=act.cible)
      and r.pose_on between p.debut and p.today) poses,
    coalesce((select jsonb_agg(to_jsonb(r) order by r.booked_on desc,r.onify_id) from rdv_retenus r
      where r.advisor_id is not null and (act.cible is null or r.advisor_id=act.cible)
      and r.booked_on between p.debut and p.today),'[]'::jsonb) rdv
  from periodes p cross join acteur act
)
select case when not exists(select 1 from acteur) then null else jsonb_build_object(
  'advisor_par_defaut',(select d.advisor_id from public.commercial_rdv_defaut d join acteur x on x.workspace_id=d.workspace_id),
  'equipe',coalesce((select jsonb_agg(to_jsonb(e) order by e.nom,e.id) from equipe e),'[]'::jsonb),
  'file',coalesce((select jsonb_agg(to_jsonb(f) order by f.groupe,f.rang) from file f),'[]'::jsonb),
  'semaine',(select to_jsonb(i)-'periode' from indicateurs i where i.periode='semaine'),
  'mois',(select to_jsonb(i)-'periode' from indicateurs i where i.periode='mois'),
  'a_attribuer',coalesce((select jsonb_agg(to_jsonb(q)) from (
    select r.* from rdv_retenus r cross join horloge h cross join acteur x
    where x.role='admin' and (r.advisor_id is null or r.par_defaut) and r.booked_on>=least(h.mois,h.semaine)-45
    order by r.booked_on desc,r.onify_id limit 150
  ) q),'[]'::jsonb)
) end;
$$;

revoke all on function public.accueil_commercial(uuid) from public,anon,authenticated;
grant execute on function public.accueil_commercial(uuid) to authenticated;
notify pgrst, 'reload schema';

