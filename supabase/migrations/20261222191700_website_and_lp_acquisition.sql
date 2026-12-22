-- Source commerciale des nouveaux formulaires. Préserver la source technique
-- et ne pas deviner la page des dossiers historiques.
set local lock_timeout = '4s';

alter table public.leads
  drop constraint leads_acquisition_source_check,
  add constraint leads_acquisition_source_check
    check (acquisition_source in ('google', 'website', 'google_ads', 'meta', 'referral', 'unknown'));

comment on column public.leads.acquisition_source is
  'Canal commercial. Site classique = website, page /lp = google_ads, page non transmise = unknown.';

create or replace function public.set_lead_acquisition_on_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  chemin text;
begin
  if new.acquisition_source is null then
    if new.source = 'webhook'
       and new.raw_payload ->> 'source' = 'site_web'
       and new.raw_payload ->> 'event_type' in ('website_booking', 'website_contact') then
      chemin := split_part(split_part(btrim(new.raw_payload ->> 'page_path'), '?', 1), '#', 1);
      if lower(chemin) in ('/lp', '/lp/') then
        new.acquisition_source := 'google_ads';
        new.raw_payload := jsonb_set(new.raw_payload, '{page_path}', '"/lp"'::jsonb);
      elsif left(chemin, 1) = '/' and left(chemin, 2) <> '//' and chemin !~ '[[:space:][:cntrl:]]' then
        new.acquisition_source := 'website';
        new.raw_payload := jsonb_set(new.raw_payload, '{page_path}', to_jsonb(chemin));
      else
        new.acquisition_source := 'unknown';
      end if;
    elsif new.source in ('meta', 'google_ads') then
      new.acquisition_source := new.source;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.set_lead_acquisition_on_insert() from public, anon, authenticated;
