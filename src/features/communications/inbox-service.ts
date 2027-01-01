import { supabase } from '@/lib/supabase';
import type { Communication } from '@/types';
const types = ["sms_outbound","sms_inbound","call_outbound","call_inbound","call_missed","voicemail","note"] as const;
export const PAGE_INBOX = 200;

export async function fetchInboxEvents(workspaceId: string, limit: number, providerOnly: boolean): Promise<Communication[]> {
  const result: Communication[] = [];
  for(let offset = 0; offset < limit; offset += PAGE_INBOX) {
    let q = supabase.from('communications').select('*').eq('workspace_id',workspaceId)
      .in('type', providerOnly ? ['call_inbound','call_outbound','call_missed','voicemail'] : [...types]);
    if (providerOnly) q = q.eq('provider','onoff');
    const { data,error } = await q.order('created_at',{ascending:false}).order('id',{ascending:false})
      .range(offset, Math.min(offset+PAGE_INBOX,limit)-1);
    if(error) throw new Error(error.message);
    const rows = (data ?? []) as Communication[];
    result.push(...rows);
    if(rows.length<PAGE_INBOX) break;
  }
  return result;
}
