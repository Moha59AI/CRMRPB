-- Le catalogue commercial est importé séparément, dans l'espace de l'atelier.
create table if not exists public.lead_gift_guides (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  rules jsonb not null check (jsonb_typeof(rules) = 'object'),
  variants jsonb not null check (jsonb_typeof(variants) = 'array')
);

alter table public.lead_gift_guides enable row level security;
revoke all on public.lead_gift_guides from public, anon, authenticated;
grant select on public.lead_gift_guides to authenticated;

drop policy if exists read_commercial_gift_guide on public.lead_gift_guides;
create policy read_commercial_gift_guide on public.lead_gift_guides
for select to authenticated using (
  workspace_id = public.get_workspace_id()
  and public.a_role(array['admin', 'manager', 'advisor'])
);
