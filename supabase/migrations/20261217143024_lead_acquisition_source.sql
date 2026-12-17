-- Keep legacy intake source and tracking fields untouched. No historical rewrite.
alter table public.leads
  add column acquisition_source text
    constraint leads_acquisition_source_check
    check (acquisition_source in ('google', 'google_ads', 'meta', 'referral', 'unknown'));

comment on column public.leads.acquisition_source is
  'Canal commercial. Les formulaires du site sont classes Google Ads par convention, independamment des preuves de clic.';

create function public.set_lead_acquisition_on_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.acquisition_source is null then
    if new.source = 'webhook'
       and new.raw_payload ->> 'source' = 'site_web'
       and new.raw_payload ->> 'event_type' in ('website_booking', 'website_contact') then
      new.acquisition_source := 'google_ads';
    elsif new.source in ('meta', 'google_ads') then
      new.acquisition_source := new.source;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.set_lead_acquisition_on_insert() from public, anon, authenticated;

create trigger set_lead_acquisition_on_insert
before insert on public.leads
for each row execute function public.set_lead_acquisition_on_insert();

notify pgrst, 'reload schema';
