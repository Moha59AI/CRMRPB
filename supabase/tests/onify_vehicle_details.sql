-- Assertions pures : aucune fiche client n'est creee ou modifiee.
do $$
declare
  v jsonb;
begin
  v := public.normaliser_vehicule_onify(jsonb_build_object(
    'immat', ' AA-123-BB ', 'brand', 'Renault', 'brand_model', 'Renault Clio',
    'vin', 'VF100000000000001', 'year', '2020', 'kilometrage', '0',
    'franchise', '250', 'montant_ttc', '1200',
    'vehicle_raw_data', jsonb_build_object(
      'immat', 'AA123BB', 'vin', 'VF100000000000001', 'energie', 'Diesel',
      'boite_vitesse', 'Manuelle', 'date1erCir_us', '2020-03-15',
      'puisFisc', '5', 'puisFiscReelCH', '90', 'photo_modele', 'https://exemple.invalid/photo.jpg',
      'client', 'DONNEE A NE PAS EXPOSER'
    )::text
  ));
  if v->>'registration' is distinct from 'AA-123-BB' or v->>'model' is distinct from 'Clio'
     or v->>'vin' is distinct from 'VF100000000000001' or v->>'mileage' is distinct from '0'
     or v->>'fuel' is distinct from 'Diesel' or v->>'first_registration' is distinct from '2020-03-15' then
    raise exception 'Le format courant et la fiche technique doivent etre normalises';
  end if;
  if v ?| array['franchise', 'montant_ttc', 'photo_modele', 'client', 'vehicle_raw_data'] then
    raise exception 'Seule la liste autorisee de champs vehicule peut etre exposee';
  end if;

  v := public.normaliser_vehicule_onify('{
    "immat":"CC-456-DD", "VIN":"VF200000000000002", "fabrication_year":"2015",
    "initial_entry":"2015-04-29", "vehicle":{"immat":"CC456DD","brand":"Peugeot","model":"208","vin":"VF200000000000002","year":"2015"}
  }'::jsonb);
  if v->>'make' is distinct from 'Peugeot' or v->>'year' is distinct from '2015'
     or v->>'first_registration' is distinct from '2015-04-29' or v->>'vin' is distinct from 'VF200000000000002' then
    raise exception 'Le format historique doit rester lisible';
  end if;

  v := public.normaliser_vehicule_onify('{
    "immat":"AA123BB", "brand":"Renault", "vin":"VF100000000000001",
    "vehicle":{"immat":"ZZ999ZZ","model":"AUTRE VOITURE","vin":"VF900000000000009"},
    "vehicle_raw_data":"{\"immat\":\"ZZ999ZZ\",\"energie\":\"AUTRE VOITURE\"}"
  }'::jsonb);
  if v ? 'model' or v ? 'fuel' or v->>'vin' is distinct from 'VF100000000000001' then
    raise exception 'Une autre plaque imbriquee ou brute ne doit jamais enrichir ce vehicule';
  end if;

  v := public.normaliser_vehicule_onify('{
    "immat":"AA123BB", "vin":"VF100000000000001",
    "vehicle_raw_data":"{\"immat\":\"AA123BB\",\"vin\":\"VF900000000000009\",\"energie\":\"AUTRE VIN\"}"
  }'::jsonb);
  if v ? 'fuel' then
    raise exception 'Un VIN brut incompatible doit exclure les details de cette couche';
  end if;

  v := public.normaliser_vehicule_onify('{
    "immat":"", "immatriculation":"EE-789-FF", "brand":{}, "model":[],
    "year":2021, "kilometrage":12000, "vin":null, "vehicle_raw_data":"{JSON incomplet"
  }'::jsonb);
  if v->>'registration' is distinct from 'EE-789-FF' or v->>'year' is distinct from '2021'
     or v->>'mileage' is distinct from '12000' or v ?| array['make', 'model', 'vin'] then
    raise exception 'Les valeurs vides, objets et JSON incomplets doivent etre ignores';
  end if;
  if exists (select 1 from jsonb_each(v) e where jsonb_typeof(e.value) <> 'string') then
    raise exception 'Les valeurs exposees doivent toutes etre des chaines';
  end if;
  if public.normaliser_vehicule_onify(null) is distinct from '{}'::jsonb
     or public.normaliser_vehicule_onify('[]'::jsonb) is distinct from '{}'::jsonb then
    raise exception 'Une reponse absente ou inattendue doit produire une fiche vide';
  end if;

  if has_function_privilege('anon', 'public.enrichir_vehicules_onify(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.enrichir_vehicules_onify(uuid)', 'execute')
     or has_function_privilege('anon', 'public.normaliser_vehicule_onify(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.normaliser_vehicule_onify(jsonb)', 'execute') then
    raise exception 'Les fonctions serveur ne doivent pas etre appelables depuis le client';
  end if;
  if exists (
    select 1 from pg_proc
    where oid in ('public.enrichir_vehicules_onify(uuid)'::regprocedure,
                  'public.normaliser_vehicule_onify(jsonb)'::regprocedure)
      and prosecdef
  ) then
    raise exception 'Les fonctions doivent conserver les droits de leur appelant';
  end if;
end;
$$;
