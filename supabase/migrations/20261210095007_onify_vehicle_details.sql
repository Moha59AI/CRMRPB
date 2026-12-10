/*
  Les devis et factures Onify contiennent une fiche vehicule plus complete
  que le dossier Glass. Seuls ses champs techniques sont exposes au CRM.
*/
alter table public.windscreen_cases
  add column if not exists onify_vehicle_details jsonb not null default '{}'::jsonb,
  add column if not exists onify_vehicle_synced_at timestamptz;

comment on column public.windscreen_cases.onify_vehicle_details is
  'Donnees techniques Onify autorisees, rattachees au meme contact et a la meme immatriculation. Aucun montant ni document.';
comment on column public.windscreen_cases.onify_vehicle_synced_at is
  'Date du dernier import utilise pour la fiche vehicule, pas une mesure en temps reel du kilometrage.';

create or replace function public.normaliser_vehicule_onify(p_vehicule jsonb)
returns jsonb
language plpgsql
immutable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_base jsonb := case when jsonb_typeof(p_vehicule) = 'object' then p_vehicule else '{}'::jsonb end;
  v_interne jsonb;
  v_brut jsonb := '{}'::jsonb;
  v_couche jsonb;
  v_resultat jsonb := '{}'::jsonb;
  v_identite jsonb;
  v_champ record;
  v_valeur text;
  v_plaque text;
  v_vin text;
  v_plaque_couche text;
  v_vin_couche text;
  v_modele text;
  v_marque text;
begin
  v_interne := case when jsonb_typeof(v_base->'vehicle') = 'object'
    then v_base->'vehicle' else '{}'::jsonb end;
  if jsonb_typeof(v_base->'vehicle_raw_data') = 'string'
     and (v_base->>'vehicle_raw_data') is json object then
    v_brut := (v_base->>'vehicle_raw_data')::jsonb;
  end if;

  -- Le format courant prime sur l'ancien objet imbrique, puis sur la fiche
  -- technique brute. Une autre plaque ou un autre VIN exclut toute la couche.
  for v_couche in
    select value from jsonb_array_elements(jsonb_build_array(v_base, v_interne, v_brut))
  loop
    v_identite := '{}'::jsonb;
    for v_champ in
      select * from (values
        ('registration', jsonb_build_array(v_couche->'immat', v_couche->'immatriculation', v_couche->'registration', v_couche->'plaque')),
        ('vin', jsonb_build_array(v_couche->'vin', v_couche->'VIN', v_couche->'numero_serie'))
      ) as champs(nom, candidats)
    loop
      select btrim(c.value #>> '{}') into v_valeur
      from jsonb_array_elements(v_champ.candidats) with ordinality c(value, ordre)
      where jsonb_typeof(c.value) in ('string', 'number')
        and nullif(btrim(c.value #>> '{}'), '') is not null
        and lower(btrim(c.value #>> '{}')) not in ('null', 'undefined', 'n/a', '-')
      order by c.ordre limit 1;
      if v_valeur is not null then
        v_identite := v_identite || jsonb_build_object(v_champ.nom, v_valeur);
      end if;
    end loop;

    v_plaque_couche := nullif(upper(regexp_replace(v_identite->>'registration', '[^A-Za-z0-9]', '', 'g')), '');
    v_vin_couche := nullif(upper(regexp_replace(v_identite->>'vin', '[^A-Za-z0-9]', '', 'g')), '');
    if (v_plaque is not null and v_plaque_couche is not null and v_plaque <> v_plaque_couche)
       or (v_vin is not null and v_vin_couche is not null and v_vin <> v_vin_couche) then
      continue;
    end if;
    v_plaque := coalesce(v_plaque, v_plaque_couche);
    v_vin := coalesce(v_vin, v_vin_couche);

    for v_champ in
      select * from (values
        ('registration', jsonb_build_array(v_identite->'registration')),
        ('make', jsonb_build_array(v_couche->'brand', v_couche->'marque')),
        ('model', jsonb_build_array(v_couche->'model', v_couche->'modele', v_couche->'brand_model')),
        ('vin', jsonb_build_array(v_identite->'vin')),
        ('year', jsonb_build_array(v_couche->'year', v_couche->'fabrication_year')),
        ('mileage', jsonb_build_array(v_couche->'kilometrage')),
        ('first_registration', jsonb_build_array(v_couche->'initial_entry', v_couche->'date1erCir_us', v_couche->'date1erCir_fr')),
        ('fuel', jsonb_build_array(v_couche->'energie')),
        ('gearbox', jsonb_build_array(v_couche->'boite_vitesse')),
        ('engine', jsonb_build_array(v_couche->'type_moteur')),
        ('engine_code', jsonb_build_array(v_couche->'code_moteur')),
        ('trim', jsonb_build_array(v_couche->'version')),
        ('fiscal_power', jsonb_build_array(v_couche->'puisFisc')),
        ('power_hp', jsonb_build_array(v_couche->'puisFiscReelCH')),
        ('doors', jsonb_build_array(v_couche->'nb_portes')),
        ('body', jsonb_build_array(v_couche->'carrosserie')),
        ('color', jsonb_build_array(v_couche->'couleur')),
        ('cnit', jsonb_build_array(v_couche->'cnit')),
        ('mine_type', jsonb_build_array(v_couche->'type_mine'))
      ) as champs(nom, candidats)
    loop
      if v_resultat ? v_champ.nom then continue; end if;
      select btrim(c.value #>> '{}') into v_valeur
      from jsonb_array_elements(v_champ.candidats) with ordinality c(value, ordre)
      where jsonb_typeof(c.value) in ('string', 'number')
        and nullif(btrim(c.value #>> '{}'), '') is not null
        and lower(btrim(c.value #>> '{}')) not in ('null', 'undefined', 'n/a', '-')
      order by c.ordre limit 1;
      if v_valeur is not null then
        v_resultat := v_resultat || jsonb_build_object(v_champ.nom, v_valeur);
      end if;
    end loop;
  end loop;

  -- brand_model contient parfois deja la marque.
  v_marque := v_resultat->>'make';
  v_modele := v_resultat->>'model';
  if v_marque is not null and left(lower(v_modele), length(v_marque) + 1) = lower(v_marque) || ' ' then
    v_resultat := jsonb_set(v_resultat, '{model}', to_jsonb(btrim(substr(v_modele, length(v_marque) + 1))));
  end if;
  return v_resultat;
end;
$$;

revoke all on function public.normaliser_vehicule_onify(jsonb) from public, anon, authenticated;
grant execute on function public.normaliser_vehicule_onify(jsonb) to service_role;

create or replace function public.enrichir_vehicules_onify(p_workspace_id uuid)
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_modifies integer;
begin
  with sources as (
    select i.id, i.contact_id, 2 as priorite,
           public.normaliser_vehicule_onify(i.onify_payload->'vehicle') as details,
           coalesce(i.onify_synced_at, i.updated_at, i.created_at) as synchronise_le
    from public.invoices i
    where i.workspace_id = p_workspace_id and i.onify_invoice_id is not null
      and i.contact_id is not null
    union all
    select q.id, q.contact_id, 1,
           public.normaliser_vehicule_onify(q.onify_payload->'vehicle'),
           coalesce(q.onify_synced_at, q.updated_at, q.created_at)
    from public.quotes q
    where q.workspace_id = p_workspace_id and q.onify_quote_id is not null
      and q.contact_id is not null
  ), normalises as (
    select s.*,
           nullif(upper(regexp_replace(s.details->>'registration', '[^A-Za-z0-9]', '', 'g')), '') as plaque,
           nullif(upper(regexp_replace(s.details->>'vin', '[^A-Za-z0-9]', '', 'g')), '') as vin
    from sources s
  ), correspondances as (
    select c.id as dossier_id, s.*
    from public.windscreen_cases c
    join normalises s on s.contact_id = c.contact_id
      and s.plaque = nullif(upper(regexp_replace(c.onify_vehicle_registration, '[^A-Za-z0-9]', '', 'g')), '')
    where c.workspace_id = p_workspace_id and c.onify_glass_case_id is not null
  ), derniers_vin as (
    select distinct on (dossier_id) dossier_id, vin
    from correspondances where vin is not null
    order by dossier_id, synchronise_le desc nulls last, priorite desc, id desc
  ), identites as (
    select dossier_id, count(distinct vin) as nombre_vin
    from correspondances group by dossier_id
  ), compatibles as (
    select s.* from correspondances s
    left join derniers_vin v using (dossier_id)
    join identites i using (dossier_id)
    -- Si une plaque a designe plusieurs VIN, un document sans VIN ne permet
    -- plus de savoir a quel vehicule appartiennent ses informations.
    where s.vin = v.vin or (s.vin is null and i.nombre_vin <= 1)
  ), champs as (
    select distinct on (s.dossier_id, champ.key)
           s.dossier_id, champ.key, champ.value
    from compatibles s
    cross join lateral jsonb_each(s.details) champ
    order by s.dossier_id, champ.key, s.synchronise_le desc nulls last, s.priorite desc, s.id desc
  ), fiches as (
    select dossier_id, jsonb_object_agg(key, value) as details
    from champs group by dossier_id
  ), dates as (
    select dossier_id, max(synchronise_le) as synchronise_le
    from compatibles group by dossier_id
  ), projections as (
    select c.id, coalesce(f.details, '{}'::jsonb) as details,
           greatest(d.synchronise_le, c.onify_synced_at) as synchronise_le
    from public.windscreen_cases c
    left join fiches f on f.dossier_id = c.id
    left join dates d on d.dossier_id = c.id
    where c.workspace_id = p_workspace_id and c.onify_glass_case_id is not null
  )
  update public.windscreen_cases c
     set onify_vehicle_details = p.details,
         onify_vehicle_synced_at = p.synchronise_le
    from projections p
   where c.id = p.id
     and (c.onify_vehicle_details is distinct from p.details
       or c.onify_vehicle_synced_at is distinct from p.synchronise_le);
  get diagnostics v_modifies = row_count;
  return v_modifies;
end;
$$;

comment on function public.enrichir_vehicules_onify(uuid) is
  'Projette uniquement les donnees vehicule Onify sur les dossiers du meme espace, contact et plaque, sans ecraser les champs manuels du lead.';
revoke all on function public.enrichir_vehicules_onify(uuid) from public, anon, authenticated;
grant execute on function public.enrichir_vehicules_onify(uuid) to service_role;

do $$
declare
  v_espace uuid;
begin
  for v_espace in
    select distinct workspace_id from public.windscreen_cases where onify_glass_case_id is not null
  loop
    perform public.enrichir_vehicules_onify(v_espace);
  end loop;
end;
$$;
