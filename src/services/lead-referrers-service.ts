import { supabase } from '@/lib/supabase';

export type LeadReferrer = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  vehicle_registration: string | null;
};

export async function searchLeadReferrers(query: string, excludeLeadId?: string): Promise<LeadReferrer[]> {
  const { data, error } = await supabase.rpc('search_lead_referrers', {
    p_query: query,
    p_exclude_lead_id: excludeLeadId ?? null,
  });
  if (error) throw new Error(error.message);
  return (data as LeadReferrer[] | null) ?? [];
}

export async function fetchLeadReferrer(id: string): Promise<LeadReferrer | null> {
  const { data, error } = await supabase.from('leads')
    .select('id,first_name,last_name,vehicle_registration')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
