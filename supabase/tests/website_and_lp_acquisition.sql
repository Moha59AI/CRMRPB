-- Exécuter après la migration. Aucune insertion dans la table des leads réels.
begin;
create temporary table test_origine_site (
  scenario integer primary key, source text, acquisition_source text,
  raw_payload jsonb, attendu text
) on commit drop;

create trigger attribution_test before insert on test_origine_site
for each row execute function public.set_lead_acquisition_on_insert();

insert into test_origine_site
select scenario, source, canal, jsonb_build_object(
  'source', site, 'event_type', evt, 'page_path', chemin
), attendu
from (values
 (1,'webhook',null,'site_web','website_booking','/lp','google_ads'),
 (2,'webhook',null,'site_web','website_contact','/LP/?utm_campaign=x','google_ads'),
 (3,'webhook',null,'site_web','website_booking','/Lp#rdv','google_ads'),
 (4,'webhook',null,'site_web','website_booking','/','website'),
 (5,'webhook',null,'site_web','website_contact','/contact','website'),
 (6,'webhook',null,'site_web','website_booking','/prendre-rdv.php?next=/lp','website'),
 (7,'webhook',null,'site_web','website_booking','/lp-test','website'),
 (8,'webhook',null,'site_web','website_booking',null,'unknown'),
 (9,'webhook',null,'site_web','website_booking','//other/lp','unknown'),
 (10,'webhook',null,'test_local_formulaires','website_booking','/lp',null),
 (11,'meta',null,null,null,null,'meta'),
 (12,'manual','referral',null,null,null,'referral'),
 (13,'google_ads',null,null,null,null,'google_ads'),
 (14,'webhook',null,'site_web','website_pro_booking','/lp',null),
 (15,'manual','website',null,null,null,'website'),
 (16,'webhook',null,'site_web','website_contact','https://other.invalid/lp','unknown')
) as t(scenario, source, canal, site, evt, chemin, attendu);

do $$
begin
  if exists (select 1 from test_origine_site
      where acquisition_source is distinct from attendu
         or (scenario in (1, 2, 3) and raw_payload->>'page_path' is distinct from '/lp')) then
    raise exception 'Canal ou chemin incorrect';
  end if;
end $$;
rollback;
