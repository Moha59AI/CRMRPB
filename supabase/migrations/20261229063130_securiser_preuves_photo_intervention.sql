-- Keep intervention evidence tied to its exact workspace, appointment and
-- immutable photo ID. The uploader creates the metadata row FIRST, then
-- uploads the re-encoded JPEG. Never trust a client-selected storage path.
-- The accountant has no access to the intervention planning; no new read
-- privilege is granted to that role.
-- Do not remove any historical object or metadata row. NOT VALID preserves
-- older rows for administrative examination while enforcing new writes.
alter table public.intervention_photos
  add constraint intervention_photos_canonical_path
  check (storage_path = workspace_id::text || '/' || appointment_id::text || '/' || id::text || '.jpg') not valid;

drop policy if exists select_intervention_photos on public.intervention_photos;
create policy select_intervention_photos on public.intervention_photos
  for select to authenticated
  using (
    workspace_id = public.get_workspace_id()
    and storage_path = workspace_id::text || '/' || appointment_id::text || '/' || id::text || '.jpg'
    and exists (
      select 1 from public.appointments a
      where a.id = intervention_photos.appointment_id
        and a.workspace_id = intervention_photos.workspace_id
        and a.type = 'intervention'
        and (
          public.a_role(array['admin', 'manager', 'advisor'])
          or (public.a_role(array['technician']) and a.assigned_user_id = public.utilisateur_effectif())
        )
    )
  );

drop policy if exists insert_intervention_photos on public.intervention_photos;
create policy insert_intervention_photos on public.intervention_photos
  for insert to authenticated
  with check (
    workspace_id = public.get_workspace_id()
    and taken_by = public.utilisateur_effectif()
    and storage_path = workspace_id::text || '/' || appointment_id::text || '/' || id::text || '.jpg'
    and kind in ('avant', 'apres')
    and content_type = 'image/jpeg'
    and size_bytes > 0 and size_bytes <= 15728640
    and exists (
      select 1 from public.appointments a
      where a.id = intervention_photos.appointment_id
        and a.workspace_id = intervention_photos.workspace_id
        and a.type = 'intervention'
        and a.status in ('scheduled', 'confirmed', 'completed')
        and (a.lead_id is not null or a.case_id is not null)
        and (
          public.a_role(array['admin', 'manager', 'advisor'])
          or (public.a_role(array['technician']) and a.assigned_user_id = public.utilisateur_effectif())
        )
    )
  );

drop policy if exists delete_intervention_photos on public.intervention_photos;
create policy delete_intervention_photos on public.intervention_photos
  for delete to authenticated
  using (
    workspace_id = public.get_workspace_id()
    and storage_path = workspace_id::text || '/' || appointment_id::text || '/' || id::text || '.jpg'
    and exists (
      select 1 from public.appointments a
      where a.id = intervention_photos.appointment_id
        and a.workspace_id = intervention_photos.workspace_id
        and a.type = 'intervention'
        and (
          public.a_role(array['admin', 'manager'])
          or (taken_by = public.utilisateur_effectif() and (
            public.a_role(array['advisor'])
            or (public.a_role(array['technician']) and a.assigned_user_id = public.utilisateur_effectif())
          ))
        )
    )
  );

-- The metadata SELECT policy above already checks the exact appointment and
-- effective reader. Require that same metadata row for every storage action.
drop policy if exists lire_intervention_photos on storage.objects;
create policy lire_intervention_photos on storage.objects
  for select to authenticated
  using (
    bucket_id = 'intervention-photos'
    and exists (
      select 1 from public.intervention_photos p
      where p.storage_path = storage.objects.name
        and p.workspace_id = public.get_workspace_id()
        and p.storage_path = p.workspace_id::text || '/' || p.appointment_id::text || '/' || p.id::text || '.jpg'
    )
  );

drop policy if exists deposer_intervention_photos on storage.objects;
create policy deposer_intervention_photos on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'intervention-photos'
    and exists (
      select 1 from public.intervention_photos p
      join public.appointments a on a.id = p.appointment_id and a.workspace_id = p.workspace_id
      where p.storage_path = storage.objects.name
        and p.workspace_id = public.get_workspace_id()
        and p.taken_by = public.utilisateur_effectif()
        and p.storage_path = p.workspace_id::text || '/' || p.appointment_id::text || '/' || p.id::text || '.jpg'
        and p.kind in ('avant', 'apres')
        and p.content_type = 'image/jpeg'
        and p.size_bytes > 0 and p.size_bytes <= 15728640
        and a.type = 'intervention'
        and a.status in ('scheduled', 'confirmed', 'completed')
        and (a.lead_id is not null or a.case_id is not null)
        and (
          public.a_role(array['admin', 'manager', 'advisor'])
          or (public.a_role(array['technician']) and a.assigned_user_id = public.utilisateur_effectif())
        )
    )
  );

drop policy if exists retirer_intervention_photos on storage.objects;
create policy retirer_intervention_photos on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'intervention-photos'
    and exists (
      select 1 from public.intervention_photos p
      join public.appointments a on a.id = p.appointment_id and a.workspace_id = p.workspace_id
      where p.storage_path = storage.objects.name
        and p.workspace_id = public.get_workspace_id()
        and p.storage_path = p.workspace_id::text || '/' || p.appointment_id::text || '/' || p.id::text || '.jpg'
        and a.type = 'intervention'
        and (
          public.a_role(array['admin', 'manager'])
          or (p.taken_by = public.utilisateur_effectif() and (
            public.a_role(array['advisor'])
            or (public.a_role(array['technician']) and a.assigned_user_id = public.utilisateur_effectif())
          ))
        )
    )
  );

-- Immutable evidence: do not allow generic storage policies to overwrite
-- these photos through UPDATE/upsert, or move an object into this bucket.
create policy intervention_photos_interdire_update on storage.objects
  as restrictive for update to authenticated
  using (bucket_id <> 'intervention-photos')
  with check (bucket_id <> 'intervention-photos');
