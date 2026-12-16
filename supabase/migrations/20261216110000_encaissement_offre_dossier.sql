-- La commerciale ne reçoit pas de droit sur invoices : elle lit le strict
-- résultat nécessaire au plafond d'un lead de son espace, jamais les factures.
create function public.encaissement_offre_dossier(p_lead_id uuid)
returns table (statut text, ttc numeric, tva numeric)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_espace uuid := public.get_workspace_id();
  v_affaire uuid;
  v_total integer;
  v_facture public.invoices%rowtype;
begin
  if auth.uid() is null or v_espace is null
    or not coalesce(public.a_role(array['admin','manager','advisor']), false) then
    raise exception 'Accès interdit' using errcode = '42501';
  end if;
  select l.affaire_id into v_affaire
  from public.leads l where l.id = p_lead_id and l.workspace_id = v_espace;
  if not found then
    raise exception 'Accès interdit' using errcode = '42501';
  end if;
  if v_affaire is null then
    return query select 'a_verifier'::text, null::numeric, null::numeric;
    return;
  end if;
  select count(*) into v_total from (
    select 1 from public.invoices i where i.workspace_id = v_espace and i.affaire_id = v_affaire
      and i.source_system = 'onify' and i.status not in ('draft','cancelled') limit 2
  ) t;
  if v_total = 0 then
    return query select 'absent'::text, null::numeric, null::numeric;
    return;
  elsif v_total <> 1 then
    return query select 'a_verifier'::text, null::numeric, null::numeric;
    return;
  end if;
  select i.* into v_facture from public.invoices i where i.workspace_id = v_espace and i.affaire_id = v_affaire
    and i.source_system = 'onify' and i.status not in ('draft','cancelled');
  if v_facture.payment_data_complete is not true or v_facture.credit_data_complete is not true
    or v_facture.amount_paid is null or v_facture.amount_ttc is null or v_facture.remaining_amount is null
    or v_facture.tva_rate is null or v_facture.tva_rate not between 0 and 100
    or v_facture.amount_paid < 0 or v_facture.amount_paid > v_facture.amount_ttc
    or v_facture.remaining_amount < 0 then
    return query select 'a_verifier'::text, null::numeric, null::numeric;
  elsif v_facture.status <> 'paid' or v_facture.amount_paid <= 0 or v_facture.remaining_amount > 0.01 then
    return query select 'en_attente'::text, null::numeric, null::numeric;
  else
    return query select 'solde'::text, v_facture.amount_paid::numeric, v_facture.tva_rate::numeric;
  end if;
end;
$$;
revoke all on function public.encaissement_offre_dossier(uuid) from public, anon, authenticated;
grant execute on function public.encaissement_offre_dossier(uuid) to authenticated;
