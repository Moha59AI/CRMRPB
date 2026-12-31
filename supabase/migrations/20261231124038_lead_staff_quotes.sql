-- Internal lead quotations. Separate from client collection, status processing,
-- and Onify. No access for anonymous, client portal or technician roles.
create table public.lead_staff_quotes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  created_by uuid not null default auth.uid(),
  storage_path text not null unique,
  original_name text not null check (char_length(original_name) between 1 and 255),
  size_bytes bigint not null check (size_bytes between 1 and 12582912),
  created_at timestamptz not null default now(),
  check (storage_path = workspace_id::text || '/' || lead_id::text || '/' || id::text || '.pdf')
);
create index lead_staff_quotes_lead_idx on public.lead_staff_quotes(lead_id, created_at desc);
alter table public.lead_staff_quotes enable row level security;
revoke all on public.lead_staff_quotes from public, anon, authenticated;
grant select, insert on public.lead_staff_quotes to authenticated;

create policy lead_staff_quotes_select on public.lead_staff_quotes
  for select to authenticated using (
    workspace_id = (select public.get_workspace_id())
    and (select public.a_role(array['admin','manager','advisor']))
    and exists (select 1 from public.profiles p where p.id = (select auth.uid())
      and p.workspace_id = lead_staff_quotes.workspace_id and p.role in ('admin','manager','advisor'))
    and exists (select 1 from public.leads l where l.id = lead_staff_quotes.lead_id
      and l.workspace_id = lead_staff_quotes.workspace_id)
  );
create policy lead_staff_quotes_insert on public.lead_staff_quotes
  for insert to authenticated with check (
    created_by = (select auth.uid())
    and workspace_id = (select public.get_workspace_id())
    and (select public.a_role(array['admin','manager','advisor']))
    and exists (select 1 from public.profiles p where p.id = (select auth.uid())
      and p.workspace_id = lead_staff_quotes.workspace_id and p.role in ('admin','manager','advisor'))
    and exists (select 1 from public.leads l where l.id = lead_staff_quotes.lead_id
      and l.workspace_id = lead_staff_quotes.workspace_id)
    and exists (select 1 from storage.objects o where o.bucket_id = 'lead-staff-quotes'
      and o.name = lead_staff_quotes.storage_path and o.owner_id = (select auth.uid())::text)
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lead-staff-quotes', 'lead-staff-quotes', false, 12582912, array['application/pdf']);

-- Folder convention is workspace/lead/unique-uuid.pdf, independent of user-supplied filenames.
create policy lead_staff_quotes_storage_read on storage.objects
  for select to authenticated using (
    bucket_id = 'lead-staff-quotes'
    and array_length(storage.foldername(name),1) = 2
    and (storage.foldername(name))[1] = (select public.get_workspace_id())::text
    and (select public.a_role(array['admin','manager','advisor']))
    and exists (select 1 from public.profiles p where p.id = (select auth.uid())
      and p.workspace_id::text = (storage.foldername(name))[1] and p.role in ('admin','manager','advisor'))
    and exists (select 1 from public.leads l where l.id::text = (storage.foldername(name))[2]
      and l.workspace_id::text = (storage.foldername(name))[1])
  );
create policy lead_staff_quotes_storage_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'lead-staff-quotes'
    and array_length(storage.foldername(name),1) = 2
    and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    and (storage.foldername(name))[1] = (select public.get_workspace_id())::text
    and (select public.a_role(array['admin','manager','advisor']))
    and exists (select 1 from public.profiles p where p.id = (select auth.uid())
      and p.workspace_id::text = (storage.foldername(name))[1] and p.role in ('admin','manager','advisor'))
    and exists (select 1 from public.leads l where l.id::text = (storage.foldername(name))[2]
      and l.workspace_id::text = (storage.foldername(name))[1])
  );
-- Only clean up an orphan that the uploader owns; no deletion of indexed quotes.
create policy lead_staff_quotes_storage_cleanup on storage.objects
  for delete to authenticated using (
    bucket_id = 'lead-staff-quotes' and owner_id = (select auth.uid())::text
    and (storage.foldername(name))[1] = (select public.get_workspace_id())::text
    and (select public.a_role(array['admin','manager','advisor']))
    and exists (select 1 from public.profiles p where p.id = (select auth.uid())
      and p.workspace_id::text = (storage.foldername(name))[1] and p.role in ('admin','manager','advisor'))
    and not exists (select 1 from public.lead_staff_quotes q where q.storage_path = storage.objects.name)
  );
