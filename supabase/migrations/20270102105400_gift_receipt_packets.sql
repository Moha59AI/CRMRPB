create table public.gift_receipt_packets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  original_pdf text not null check (length(original_pdf) between 100 and 1400000),
  document_sha256 text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  answers jsonb,
  signed_pdf text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  signed_at timestamptz,
  revoked_at timestamptz,
  check ((answers is null) = (signed_at is null)),
  check ((signed_pdf is null) = (signed_at is null))
);
alter table public.gift_receipt_packets enable row level security;
revoke all on public.gift_receipt_packets from public, anon, authenticated;
grant select, insert, update on public.gift_receipt_packets to service_role;
create index gift_receipt_packets_lead_idx on public.gift_receipt_packets(workspace_id, lead_id, created_at desc);
