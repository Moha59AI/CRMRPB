-- Les références historiques peuvent être vérifiées sans que leur offre soit fixée.
-- Elles restent hors du sélecteur client tant qu'un administrateur n'a pas fixé le montant.
alter table public.variantes_offres alter column montant drop not null;
alter table public.variantes_offres add constraint variante_offre_active_a_un_montant
  check (not active or montant is not null);
