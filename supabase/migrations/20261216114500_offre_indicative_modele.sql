-- Repère choisi par l'administrateur avant encaissement. Ce n'est pas une
-- recette constatée et ne doit pas être écrit dans reference_encaissee_ttc.
alter table public.modeles_offres
  add column if not exists offre_indicative numeric(7,2)
  check (offre_indicative between 0.01 and 99999.99);
