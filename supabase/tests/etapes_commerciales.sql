-- Fixtures pour le schéma synthétique de tools/verify-pipeline-database.mjs.
-- Ne pas exécuter ce fichier dans la base du CRM.
begin;
do $$
declare
  w uuid := gen_random_uuid();
  autre_workspace uuid := gen_random_uuid();
  l uuid := gen_random_uuid();
  facture_draft uuid := gen_random_uuid();
  facture_annulee uuid := gen_random_uuid();
  facture_dossier uuid := gen_random_uuid();
  ailleurs uuid := gen_random_uuid();
  rdv uuid := gen_random_uuid();
  affaire uuid := gen_random_uuid();
  dossier uuid := gen_random_uuid();
  perdu uuid := gen_random_uuid();
  sav uuid := gen_random_uuid();
  archive uuid := gen_random_uuid();
  l_sans_rdv uuid := gen_random_uuid();
  second_dossier uuid := gen_random_uuid();
begin
  insert into public.leads(id,workspace_id,affaire_id,onify_case_id,status,next_action_at)
  values (l,w,affaire,dossier,'onify_processing',now()),
    (ailleurs,autre_workspace,affaire,dossier,'onify_processing',null),
    (perdu,w,affaire,dossier,'lost',null), (sav,w,affaire,dossier,'sav',null),
    (archive,w,affaire,dossier,'onify_processing',null),
    (l_sans_rdv,w,null,second_dossier,'onify_processing',null);
  update public.leads set archived_at=now() where id=archive;

  insert into public.appointments(id,workspace_id,case_id,affaire_id,lead_id,type,status,start_time,end_time)
  values (gen_random_uuid(),w,dossier,affaire,l,'meeting','confirmed',now(),now()+interval '1 hour'),
    (gen_random_uuid(),w,dossier,affaire,l,'intervention','cancelled',now(),now()+interval '1 hour'),
    (gen_random_uuid(),w,dossier,affaire,l,'intervention','scheduled',now()-interval '2 hours',now()-interval '1 hour'),
    (gen_random_uuid(),autre_workspace,null,affaire,ailleurs,'intervention','cancelled',now(),now()+interval '1 hour');

  if (select status from public.leads where id=l) is distinct from 'onify_processing' then
    raise exception 'Un RDV hors intervention, annulé ou passé ne fait pas avancer';
  end if;

  insert into public.appointments(id,workspace_id,case_id,affaire_id,lead_id,type,status,start_time,end_time)
  values (rdv,w,dossier,affaire,null,'intervention','scheduled',now(),now()+interval '1 hour');

  update public.leads set status='onify_processing',onify_synced_at=now() where id=l;
  if (select status from public.leads where id=l) is distinct from 'appointment_scheduled' then
    raise exception 'Le RDV rattaché à l’affaire résiste à la synchronisation';
  end if;

  update public.appointments set status='completed' where id=rdv;
  if (select status from public.leads where id=l) is distinct from 'intervention_done' then
    raise exception 'La pose terminée ne constitue pas une facture';
  end if;

  insert into public.invoices(id,workspace_id,affaire_id,case_id,status,amount_ttc,amount_paid,remaining_amount)
  values (facture_draft,w,affaire,dossier,'draft',900,0,900),
    (facture_annulee,w,affaire,dossier,'cancelled',900,0,900),
    (facture_dossier,w,null,second_dossier,'sent',900,0,900);

  if (select status from public.leads where id=l) is distinct from 'intervention_done' then
    raise exception 'Les brouillons et factures annulées ne clôturent pas';
  end if;
  if (select status from public.leads where id=l_sans_rdv) is distinct from 'payment_pending' then
    raise exception 'Une facture émise directement rattachée au dossier suffit';
  end if;

  update public.invoices set status='sent' where id=facture_draft;
  update public.leads set status='onify_processing',onify_synced_at=now() where id=l;
  if (select status from public.leads where id=l) is distinct from 'payment_pending' then
    raise exception 'Une facture émise ferme le parcours commercial sans être marquée payée';
  end if;
  if (select amount_paid from public.invoices where id=facture_draft) is distinct from 0 then
    raise exception 'Le règlement ne doit pas être modifié';
  end if;

  update public.invoices set status='paid',amount_paid=900,remaining_amount=0 where id=facture_draft;
  update public.leads set status='onify_processing',archived_at=now(),onify_synced_at=now() where id=perdu;
  update public.leads set status='onify_processing',onify_synced_at=now() where id in (l,sav);
  if (select status from public.leads where id=l) is distinct from 'converted'
     or (select status from public.leads where id=perdu) is distinct from 'lost'
     or (select archived_at from public.leads where id=perdu) is not null
     or (select status from public.leads where id=sav) is distinct from 'sav'
     or (select status from public.leads where id=archive) is distinct from 'onify_processing'
     or (select status from public.leads where id=ailleurs) is distinct from 'onify_processing' then
    raise exception 'Les étapes terminales, archives et autres espaces doivent rester protégés';
  end if;
  if has_function_privilege('authenticated','public.etape_commerciale_depuis_pieces(uuid,uuid,uuid,uuid)','execute')
     or has_function_privilege('anon','public.proteger_etape_commerciale_onify()','execute') then
    raise exception 'Les fonctions internes ne sont pas des RPC publiques';
  end if;
end;
$$;
rollback;
