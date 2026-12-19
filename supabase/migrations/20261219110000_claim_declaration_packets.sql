create table public.claim_declaration_packets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_ids uuid[] not null check (cardinality(lead_ids) between 1 and 2),
  token_hash text not null unique check (length(token_hash) = 64),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  answers jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  signed_at timestamptz,
  revoked_at timestamptz,
  check ((answers is null) = (signed_at is null))
);
alter table public.claim_declaration_packets enable row level security;
revoke all on public.claim_declaration_packets from anon, authenticated;
grant select, insert, update on public.claim_declaration_packets to service_role;
create index claim_declaration_packets_workspace_idx on public.claim_declaration_packets(workspace_id, created_at desc);
create index claim_declaration_packets_leads_idx on public.claim_declaration_packets using gin(lead_ids);
