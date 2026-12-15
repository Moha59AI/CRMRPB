-- Le lieu est caractéristique du rendez-vous, pas du dossier ni de son statut.
-- Aucun classement automatique des rendez-vous existants.
alter table public.appointments
  add column if not exists at_workshop boolean not null default false;

alter table public.appointments
  add constraint appointments_atelier_intervention_check
  check (not at_workshop or type is not distinct from 'intervention');
