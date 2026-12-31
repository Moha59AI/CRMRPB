-- Required for authenticated CRM INSERT/UPDATE on leads and contacts:
-- the existing Onoff expression indexes invoke this immutable, data-free helper.
-- Do not grant the service's privileged queue functions or alter any RLS policy.
GRANT EXECUTE ON FUNCTION public.onoff_contact_phone(text) TO authenticated;
