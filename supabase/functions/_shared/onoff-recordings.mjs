// Signed URLs are requested just in time and never reach the CRM, its logs or the database.
const origin = 'https://crm.relaisparebrise.fr';
const api = 'https://public-apigateway.onoffapp.net/api/v1/calls/';
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const cors = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Expose-Headers': 'X-Audio-Type',
  'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
};
const reply = (status, code = 200) => Response.json({status}, {status:code, headers:cors});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function number(value) {
  const clean = String(value ?? '').replace(/[\s().-]/g,'').replace(/^(?:\+|00)/,'').replace(/^330(?=\d{9}$)/,'33');
  return /^0[1-9]\d{8}$/.test(clean) ? '33'+clean.slice(1) : clean;
}
function timestamp(value) {
  const s = String(value ?? '').trim().replace(/ UTC$/, 'Z').replace(' ', 'T');
  return Date.parse(/(Z|[+-]\d\d:?\d\d)$/i.test(s) ? s : s+'Z');
}
export function verifyLog(log, call) {
  if (!log?.id || String(log.id) !== call.call_id) return 'mismatch_id';
  if (!call.line || number(log.numberIdRef) !== call.line) return 'mismatch_line';
  if (!call.phone || '+'+number(log.externalNumber ?? log.externalPhoneNumber) !== call.phone) return 'mismatch_phone';
  if (String(log.direction).toLowerCase() !== call.direction) return 'mismatch_direction';
  if (!['ANSWER','ANSWERED','CONNECTED','COMPLETED'].includes(String(log.status).toUpperCase())) return 'mismatch_status';
  const difference = timestamp(log.startedDate)-timestamp(call.started_at);
  if (!Number.isFinite(difference) || Math.abs(difference)>5000) return 'mismatch_time';
  return 'verified';
}
export function mediaUrl(raw) {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash) return null;
    if (!/^[a-z0-9][a-z0-9.-]*\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(u.hostname)) return null;
    return u.href;
  } catch { return null; }
}

function backend(url,key,request) {
  if (!url || !key) throw new Error('Missing configuration');
  async function call(path, body, auth) {
    const res = await request(url+path,{
      method:body?'POST':'GET', redirect:'error', signal:AbortSignal.timeout(6000),
      headers:{'Content-Type':'application/json', apikey:key, Authorization:auth || 'Bearer '+key},
      body:body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error('Backend unavailable');
    return await res.json();
  }
  const rpc = (name,body) => call('/rest/v1/rpc/'+name,body);
  const keys = new Map();
  async function provider(job,path) {
    if (!uuid(job.installation) || !/^[a-zA-Z0-9_-]{1,128}$/.test(job.call_id)) throw new Error('Invalid binding');
    if (!keys.has(job.installation)) {
      const value = await rpc('vault_read_secret',{secret_name:'onoff_api_'+job.installation});
      if (typeof value !== 'string' || !/^[\x21-\x7e]{8,2048}$/.test(value)) throw new Error('Unavailable');
      keys.set(job.installation,value);
    }
    const res = await request(api+job.call_id+'/'+path, {
      method:'GET', redirect:'error', signal:AbortSignal.timeout(8000),
      headers:{'X-API-KEY':keys.get(job.installation),Accept:'application/json'},
    });
    if (!res.ok) {
      await res.body?.cancel();
      return {issue:(path==='logs'?'log_':'audio_')+res.status};
    }
    return {data:await res.json()};
  }
  return {rpc, provider, user: auth=>call('/auth/v1/user',undefined,auth)};
}

const mimeTypes = {
  mp4:'audio/mp4',m4a:'audio/mp4',aac:'audio/aac',mp3:'audio/mpeg',
  wav:'audio/wav',ogg:'audio/ogg',webm:'audio/webm',amr:'audio/amr',
};
async function audio(db,job,request,probe) {
  const result = await db.provider(job,'recording');
  if (result.issue) return result;
  const src = mediaUrl(result.data?.url);
  if (!src) return {issue:'invalid_media_url'};
  // Check only the first bytes while indexing. Never forward provider credentials to S3.
  const media = await request(src,{
    method:'GET', redirect:'error', signal:AbortSignal.timeout(probe?7000:45000),
    headers:probe?{Range:'bytes=0-31'}:{},
  });
  const type = (media.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  const ext = new URL(src).pathname.split('.').pop().toLowerCase();
  const mime = Object.values(mimeTypes).includes(type) ? type : Object.hasOwn(mimeTypes,ext) ? mimeTypes[ext] : null;
  const size = Number(media.headers.get('content-length') ?? -1);
  let issue = null;
  if (media.status!==200 && !(probe && media.status===206)) issue = 'media_'+media.status;
  else if (!media.body || size===0 || size>100*1024*1024 || !mime || /^(text\/|application\/(json|xml))/.test(type)) issue='bad_media';
  if (issue || probe) {
    await media.body?.cancel();
    return {issue};
  }
  return {mime,body:media.body};
}

export function syncHandler(url,key,request=fetch,pause=delay) {
  return async req=>{
    const token = req.headers.get('x-recording-ticket');
    if (req.method!=='POST' || !token || !/^[a-f0-9]{64}$/.test(token)) return reply('forbidden',403);
    try {
      const db = backend(url,key,request);
      const jobs = await db.rpc('onoff_recording_claim',{p_ticket:token});
      if (!Array.isArray(jobs)) return reply('forbidden',403);
      const until = Date.now()+38000;
      let first = true;
      for (const job of jobs) {
        if (Date.now()>until) break;
        if (!first) await pause(610);
        first = false;
        let reason;
        try {
          const log = await db.provider(job,'logs');
          reason = log.issue || verifyLog(log.data,job);
          if (reason==='verified') {
            await pause(610);
            const test = await audio(db,job,request,true);
            reason = test.issue || 'ready';
          }
        } catch { reason='unavailable'; }
        await db.rpc('onoff_recording_finish',{p_id:job.id,p_lease:job.lease,p_reason:reason});
        if (['log_429','audio_429','log_401','audio_401'].includes(reason)) break;
      }
      return reply('ok');
    } catch { return reply('unavailable',503); }
  };
}

export function playbackHandler(url,key,request=fetch) {
  return async req=>{
    if (req.headers.has('origin') && req.headers.get('origin')!==origin) return reply('forbidden',403);
    if (req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
    if (req.method!=='POST') return reply('forbidden',405);
    const auth = req.headers.get('authorization') || '';
    if (!/^Bearer [^\s]+$/i.test(auth)) return reply('forbidden',401);
    if (Number(req.headers.get('content-length'))>1024) return reply('forbidden',400);
    const input = await req.json().catch(()=>null);
    if (!uuid(input?.communication_id) || Object.keys(input).length!==1) return reply('forbidden',400);
    try {
      const db = backend(url,key,request);
      const user = await db.user(auth).catch(()=>null);
      if (!uuid(user?.id)) return reply('forbidden',401);
      const job = await db.rpc('onoff_recording_access',{p_actor:user.id,p_id:input.communication_id});
      if (!job) return reply('forbidden',403);
      const result = await audio(db,job,request,false);
      if (result.issue) return reply(result.issue==='audio_404'?'expired':'unavailable');
      return new Response(result.body,{headers:{...cors,'Content-Type':'application/octet-stream','X-Audio-Type':result.mime}});
    } catch { return reply('unavailable'); }
  };
}
