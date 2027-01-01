/*
 * Relevés importés en lecture seule : aucune écriture de paiement ni
 * modification de supplier_expenses ou des autres modules.
 * Une ligne par espace et mois, avec dates réelles de couverture.
 * Les totaux bancaires sont des flux bruts en euros, pas des montants de CA.
 * Aucun IBAN, libellé de transaction, nom de client/salarié ni justificatif
 * confidentiel n'est stocké dans ces agrégats.
 */
create table public.finance_tiime_periods (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  imported_at timestamptz not null default now(),
  bank_received_ttc numeric(15,2) check (bank_received_ttc >= 0),
  bank_paid_ttc numeric(15,2) check (bank_paid_ttc >= 0),
  bank_internal_received_ttc numeric(15,2) check (bank_internal_received_ttc >= 0),
  bank_internal_paid_ttc numeric(15,2) check (bank_internal_paid_ttc >= 0),
  bank_receipts_verified boolean not null default false,
  bank_outflows_verified boolean not null default false,
  charge_breakdown jsonb not null default '{}'::jsonb check (jsonb_typeof(charge_breakdown) = 'object'),
  charges_complete boolean not null default false,
  notes text,
  primary key (workspace_id, period_start),
  check (period_end >= period_start and date_trunc('month', period_start::timestamp) = date_trunc('month', period_end::timestamp)),
  check (not bank_receipts_verified or bank_received_ttc is not null),
  check (not bank_outflows_verified or bank_paid_ttc is not null),
  check (bank_internal_received_ttc is null or (bank_received_ttc is not null and bank_internal_received_ttc <= bank_received_ttc)),
  check (bank_internal_paid_ttc is null or (bank_paid_ttc is not null and bank_internal_paid_ttc <= bank_paid_ttc))
);
-- Un deuxième export du même mois remplace le relevé contrôlé, n'est pas ajouté.
create unique index finance_tiime_periods_workspace_month_idx
  on public.finance_tiime_periods (workspace_id, date_trunc('month', period_start::timestamp));

alter table public.finance_tiime_periods enable row level security;
revoke all on table public.finance_tiime_periods from public, anon, authenticated;
grant select on table public.finance_tiime_periods to authenticated;

create policy finance_tiime_periods_select on public.finance_tiime_periods
  for select to authenticated
  using (workspace_id = public.get_workspace_id() and public.a_role(array['admin', 'accountant']));

comment on table public.finance_tiime_periods is
  'Agrégats Tiime vérifiés en lecture seule pour Finance. Indépendants des achats vitrage, des factures et des écritures de règlements CRM.';
