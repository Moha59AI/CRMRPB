-- Limit the IONOS HTML backfill to rows that actually need enrichment.
-- Match workspace/provider filters and newest-first ordering. Keep provider
-- in the key so the partial predicate also works with prepared parameters.
create index if not exists communications_html_backfill_idx
  on public.communications (workspace_id, provider, created_at desc)
  include (external_id)
  where email_html is null and external_id is not null;
