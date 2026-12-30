import { timingSafeEqual } from 'node:crypto';
import { processContact } from '../_shared/onoff-contacts.mjs';

const url=Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const reply=(status:number,data:Record<string,unknown>={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});

function authorized(request:Request) {
  const supplied=request.headers.get('apikey')??'';
  try {
    const expected=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')??'{}').automations??'';
    const enc=new TextEncoder(),a=enc.encode(supplied),b=enc.encode(expected);
    return a.length>0&&a.length===b.length&&timingSafeEqual(a,b);
  } catch{return false;}
}
async function rpc(name:string,body:Record<string,unknown>) {
  const response=await fetch(url+'/rest/v1/rpc/'+name,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},body:JSON.stringify(body),
  });
  if(!response.ok) throw new Error('Database unavailable');
  return response.json();
}
type Job={id:string;lease:string;installation:string;line:string;targetMember:string;targetEmail:string;origin:'future'|'history';firstName:string|null;lastName:string|null;phone:string|null;active:boolean;attempts:number;ageSeconds:number};
Deno.serve(async(request:Request)=>{
  if(request.method!=='POST')return reply(405);
  if(!authorized(request))return reply(401);
  if(!url||!serviceKey)return reply(503);
  const start=Date.now();
  let processed=0;
  // Ephemeral per-invocation member inventory; never persisted or returned.
  const cache=new Map<string,{member:string;phones:Set<string>}>();
  try {
    // Never trust a request body to choose workspace, member, or customer.
    // Short work window; the minute cron processes the rest.
    for(let i=0;i<30&&Date.now()-start<65000;i++){
      const job:Job|null=await rpc('onoff_claim_contact',{});
      if(!job)break;
      await processContact(job,{
        key:(installation:string)=>rpc('vault_read_secret',{secret_name:'onoff_api_'+installation}),
        reserve:(j:Job,member:string,phone:string)=>rpc('onoff_reserve_contact',{p_job:j.id,p_lease:j.lease,p_line:j.line,p_member:member,p_phone:phone}),
        finish:(j:Job,result:string,error:string|null,member:string|null,phone:string|null,release:boolean,resolution:string|null)=>rpc('onoff_finish_contact',
          {p_job:j.id,p_lease:j.lease,p_result:result,p_error:error,p_member:member,p_phone:phone,p_release:release,p_resolution:resolution}),
      },fetch,undefined,cache);
      processed++;
    }
    return reply(200,{processed});
  }catch{return reply(503);}
});
