-- Un barème par espace, sans modifier l'ancien guide et sans migration des dossiers clients.
create table public.baremes_offres (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  reste_min_ht numeric(7,2) not null check (reste_min_ht between 0.01 and 99999.99),
  offre_min numeric(7,2) not null check (offre_min between 0.01 and 99999.99),
  seuil_intermediaire_ttc numeric(7,2) not null check (seuil_intermediaire_ttc between 0.01 and 99999.99),
  plafond_intermediaire numeric(7,2) not null,
  seuil_superieur_ttc numeric(7,2) not null,
  plafond_superieur numeric(7,2) not null,
  pas numeric(7,2) not null check (pas between 0.01 and 99999.99),
  check (seuil_superieur_ttc <= 99999.99 and seuil_intermediaire_ttc < seuil_superieur_ttc),
  check (offre_min <= plafond_intermediaire and plafond_intermediaire <= plafond_superieur and plafond_superieur <= 99999.99)
);

create table public.modeles_offres (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  marque text not null check (char_length(btrim(marque)) between 1 and 60),
  modele text not null check (char_length(btrim(modele)) between 1 and 100),
  options_vitrage text not null default '' check (char_length(options_vitrage) <= 450),
  reference_encaissee_ttc numeric(7,2) check (reference_encaissee_ttc between 0.01 and 99999.99),
  reference_achat_ht numeric(7,2) check (reference_achat_ht between 0.01 and 99999.99),
  plafond numeric(7,2) check (plafond between 0.01 and 99999.99),
  primary key (workspace_id, marque, modele)
);

alter table public.baremes_offres enable row level security;
alter table public.modeles_offres enable row level security;
revoke all on public.baremes_offres, public.modeles_offres from public, anon, authenticated;
grant select, insert, update on public.baremes_offres, public.modeles_offres to authenticated;

create policy lire_bareme_offres on public.baremes_offres for select to authenticated
using (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin','manager','advisor'])));
create policy lire_modeles_offres on public.modeles_offres for select to authenticated
using (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin','manager','advisor'])));

-- Aucun changement depuis un compte commercial, gestionnaire ou une session déléguée.
create policy inserer_bareme_offres on public.baremes_offres for insert to authenticated
with check (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin']))
  and (select public.utilisateur_effectif()) = (select auth.uid()));
create policy modifier_bareme_offres on public.baremes_offres for update to authenticated
using (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin']))
  and (select public.utilisateur_effectif()) = (select auth.uid()))
with check (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin']))
  and (select public.utilisateur_effectif()) = (select auth.uid()));
create policy inserer_modeles_offres on public.modeles_offres for insert to authenticated
with check (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin']))
  and (select public.utilisateur_effectif()) = (select auth.uid()));
create policy modifier_modeles_offres on public.modeles_offres for update to authenticated
using (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin']))
  and (select public.utilisateur_effectif()) = (select auth.uid()))
with check (workspace_id = (select public.get_workspace_id()) and (select public.a_role(array['admin']))
  and (select public.utilisateur_effectif()) = (select auth.uid()));
