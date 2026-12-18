-- Isolated CRM drafts. Only the authenticated, workspace-scoped Edge Function
-- may access data; existing Onify mirrors, policies and billing stay unchanged.
create table public.crm_quote_drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 22000),
  state text not null default 'local' check (state in ('local','sending','synced','review')),
  version integer not null default 1 check (version > 0),
  onify_contact_id text,
  onify_id text,
  onify_code text,
  onify_total_ttc numeric(12,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_quote_drafts_synced_has_identifier check (
    state <> 'synced' or (onify_id is not null and onify_code is not null and onify_total_ttc is not null)
  )
);
alter table public.crm_quote_drafts enable row level security;
revoke all on public.crm_quote_drafts from public, anon, authenticated;
grant select, insert, update on public.crm_quote_drafts to service_role;
create index crm_quote_drafts_lead_idx on public.crm_quote_drafts(workspace_id,lead_id,updated_at desc);
create unique index crm_quote_drafts_onify_idx on public.crm_quote_drafts(workspace_id,onify_id)
  where onify_id is not null;
