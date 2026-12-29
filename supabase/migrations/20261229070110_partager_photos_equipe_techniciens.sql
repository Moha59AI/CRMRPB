-- Evidence follows the shared intervention planning within one workspace.
-- Remove assignment as a requirement for photo access only. Retain the exact
-- appointment/tenant/path, category, author, size, MIME, status, and case rules.
-- Cleanup of a failed upload stays limited to its author (or admin/manager).
-- The existing storage SELECT follows metadata RLS; UPDATE remains forbidden.
-- Appointment permissions, profiles, and all other buckets/tables are untouched.

alter policy select_intervention_photos on public.intervention_photos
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
          or public.a_role(array['technician'])
        )
    )
  );

alter policy insert_intervention_photos on public.intervention_photos
  with check (
    workspace_id = public.get_workspace_id()
    and taken_by = public.utilisateur_effectif()
    and storage_path = workspace_id::text || '/' || appointment_id::text || '/' || id::text || '.jpg'
    and kind in ('avant', 'apres', 'kilometrage')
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
          or public.a_role(array['technician'])
        )
    )
  );

alter policy delete_intervention_photos on public.intervention_photos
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
            or public.a_role(array['technician'])
          ))
        )
    )
  );

alter policy deposer_intervention_photos on storage.objects
  with check (
    bucket_id = 'intervention-photos'
    and exists (
      select 1 from public.intervention_photos p
      join public.appointments a on a.id = p.appointment_id and a.workspace_id = p.workspace_id
      where p.storage_path = storage.objects.name
        and p.workspace_id = public.get_workspace_id()
        and p.taken_by = public.utilisateur_effectif()
        and p.storage_path = p.workspace_id::text || '/' || p.appointment_id::text || '/' || p.id::text || '.jpg'
        and p.kind in ('avant', 'apres', 'kilometrage')
        and p.content_type = 'image/jpeg'
        and p.size_bytes > 0 and p.size_bytes <= 15728640
        and a.type = 'intervention'
        and a.status in ('scheduled', 'confirmed', 'completed')
        and (a.lead_id is not null or a.case_id is not null)
        and (
          public.a_role(array['admin', 'manager', 'advisor'])
          or public.a_role(array['technician'])
        )
    )
  );


alter policy retirer_intervention_photos on storage.objects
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
            or public.a_role(array['technician'])
          ))
        )
    )
  );
