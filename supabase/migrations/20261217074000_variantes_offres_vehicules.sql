-- Ajout sans remplacer le barème général ni les offres déjà enregistrées.
create table public.variantes_offres (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  marque text not null,
  modele text not null,
  generation text not null check (char_length(btrim(generation)) between 1 and 80),
  options_vitrage text not null default '' check (char_length(options_vitrage) <= 120),
  montant numeric(7,2) not null check (montant between 0.01 and 99999.99),
  reference_achat_ht numeric(7,2) check (reference_achat_ht between 0.01 and 99999.99),
  active boolean not null default true,
  unique (workspace_id, id),
  foreign key (workspace_id, marque, modele) references public.modeles_offres(workspace_id, marque, modele) on delete cascade
);
create unique index variantes_offres_version_unique
  on public.variantes_offres (workspace_id, marque, modele, lower(btrim(generation)), lower(btrim(options_vitrage)));

alter table public.variantes_offres enable row level security;
revoke all on public.variantes_offres from public, anon, authenticated;
grant select, insert, update on public.variantes_offres to authenticated;
create policy lire_variantes_offres on public.variantes_offres for select to authenticated
using (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin','manager','advisor'])));
create policy inserer_variantes_offres on public.variantes_offres for insert to authenticated
with check (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin']))
  and (select public.utilisateur_effectif()) = (select auth.uid()));
create policy modifier_variantes_offres on public.variantes_offres for update to authenticated
using (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin']))
  and (select public.utilisateur_effectif()) = (select auth.uid()))
with check (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin']))
  and (select public.utilisateur_effectif()) = (select auth.uid()));

alter table public.leads add column offer_variant_id uuid;
alter table public.leads add constraint leads_variante_offre_espace
  foreign key (workspace_id, offer_variant_id) references public.variantes_offres(workspace_id, id)
  on delete set null (offer_variant_id);
