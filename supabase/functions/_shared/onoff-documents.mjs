import { createHash } from 'node:crypto';
import { contactApi } from './onoff-contacts.mjs';

const origin = 'https://crm.relaisparebrise.fr';
const portal = origin + '/d/';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const isId=value=>typeof value==='string' && uuid.test(value);
const token = /^(?:[A-Za-z0-9_-]{24}|[a-f0-9]{64})$/;
const digest = value => createHash('sha256').update(value, 'utf8').digest('hex');
const cors = {
  'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
  'Cache-Control':'no-store',
};
const errors = {
  line:'La ligne Onoff n’est pas disponible pour ce compte.',
  phone:'Vérifiez le mobile français du client, sa fiche et ses préférences de contact.',
  changed:'La demande a changé. Actualisez le dossier avant de continuer.',
  expired:'Ce lien n’est plus valide. Actualisez le dossier.',
  recent:'Un envoi a déjà été lancé ou le lien a déjà été utilisé. Vérifiez la conversation Onoff.',
  unavailable:'Connexion à Onoff indisponible. Vérifiez la configuration.',
};
const blocked = code => ({status:'blocked',error:Object.hasOwn(errors,code) ? errors[code] : errors.unavailable});
const reply = (data, status=200) => Response.json(data,{status,headers:cors});

function template(kind, row) {
  const followup = kind==='followup' || kind==='reminder';
  const labels = new Map([
    ['registration','votre carte grise'],['insurance_cert','votre attestation'],
    ['technical_inspection','votre contrôle technique'],
  ]);
  const pieces = row.missing.map(t => labels.get(t));
  const what = pieces.length && pieces.length<=2 && pieces.every(Boolean)
    ? pieces.join(' et ') : followup ? 'les pièces manquantes' : 'vos documents';
  return 'Bonjour, merci de déposer ' + what + ' ici : [lien privé] - Relais Pare-Brise';
}

// Allow only a server-provisioned EU hook. No caller-supplied URLs, line,
// recipient, headers or message are forwarded to Make.
function parseRoute(raw) {
  const cfg = JSON.parse(raw);
  if (!cfg || !isId(cfg.targetId) || typeof cfg.hook!=='string' ||
      !/^https:\/\/hook\.eu[1-9]\d*\.make\.com\/[A-Za-z0-9_-]{20,128}$/.test(cfg.hook) ||
      typeof cfg.key!=='string' || !/^[\x21-\x7e]{24,256}$/.test(cfg.key))
    throw new Error('Bad route');
  return cfg;
}

async function parseBody(req) {
  if (!req.body || Number(req.headers.get('content-length'))>2048) return null;
  const bytes=new Uint8Array(2048);
  let length=0;
  for await (const part of req.body) { bytes.set(part,length); length+=part.length; }
  const b=JSON.parse(new TextDecoder().decode(bytes.subarray(0,length)));
  if (!b || !['preview','send','status'].includes(b.action)) return null;
  if (b.action!=='preview' && !isId(b.attempt_id)) return null;
  if (b.action==='status') return b;
  if (['from','to','message','url','hook','sender','recipient','key'].some(k=>Object.hasOwn(b,k))) return null;
  if (!isId(b.lead_id) || (b.request_id!=null && !isId(b.request_id)) ||
      typeof b.phone!=='string' || !/^\+33[67]\d{8}$/.test(b.phone) ||
      !['link','request','followup','reminder'].includes(b.kind)) return null;
  if (b.kind==='link' && !b.link) return null;
  if (b.kind==='reminder' && !b.request_id) return null;
  if (b.link!=null && (!b.request_id || typeof b.link!=='string' || !b.link.startsWith(portal)
    || !token.test(b.link.slice(portal.length)))) return null;
  if (b.action==='send' && (typeof b.snapshot!=='string' || !/^[a-f0-9]{64}$/.test(b.snapshot))) return null;
  return b;
}

export function documentSmsHandler(url, serviceKey, fetcher=fetch, pause) {
  if (!url || !serviceKey) throw new Error('Missing configuration');
  return async function handle(req) {
    if (req.headers.has('origin') && req.headers.get('origin')!==origin) return reply({},403);
    if (req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
    if (req.method!=='POST') return reply({},405);
    const auth=req.headers.get('authorization')??'';
    if (!/^Bearer [^\s]+$/i.test(auth)) return reply({},401);
    const input=await parseBody(req).catch(()=>null);
    if (!input) return reply(blocked('phone'));
    const {action,lead_id:lead,kind}=input;
    const attempt=action==='preview'?null:input.attempt_id;
    const call=async (path, body, asUser=false, method=body?'POST':'GET')=>{
      const response=await fetcher(url+path,{
        method,redirect:'error',signal:AbortSignal.timeout(6000),
        headers:{'Content-Type':'application/json',apikey:serviceKey,Authorization:asUser?auth:'Bearer '+serviceKey},
        body:body?JSON.stringify(body):undefined,
      });
      if (!response.ok) throw new Error('Unavailable');
      const data=await response.text();
      return data ? JSON.parse(data) : null;
    };
    const db=(path,...args)=>call('/rest/v1/'+path,...args);
    const secret=name=>db('rpc/vault_read_secret',{secret_name:name});
    let reserved=false, attempted=false, record='';
    try {
      const user=await call('/auth/v1/user',undefined,true).catch(()=>null);
      if (!user || !isId(user.id)) return reply({},401);
      const [profile]=await db('profiles?select=role,workspace_id&id=eq.'+user.id);
      if (!profile || !['admin','manager','advisor'].includes(profile.role) || !isId(profile.workspace_id))
        return reply({},403);
      record='onoff_document_dispatch?id=eq.'+attempt+'&actor_id=eq.'+user.id;
      if (action==='status') {
        const [row]=await db(record+'&select=state');
        return reply({status:['confirmed','submitted'].includes(row?.state)?row.state:'unknown'});
      }
      const raw=await secret('onoff_make_docs_'+profile.workspace_id);
      if (!raw) return reply(action==='preview'?{status:'disabled'}:blocked('unavailable'));
      const route=parseRoute(raw);
      const supplied=input.link?.slice(portal.length)??null;
      const gate=(step,id,hash)=>db('rpc/onoff_document_gate',{
        p_action:step,p_actor:user.id,p_target:route.targetId,p_lead:lead,p_phone:input.phone,
        p_attempt:attempt??null,p_request:id??null,p_hash:hash,
      });
      const row=await gate('preview',input.request_id,supplied?digest(supplied):null);
      if (row.error) return reply(blocked(row.error));
      if (!isId(row.installation) || !/^33[67]\d{8}$/.test(row.line) || row.phone!==input.phone ||
          !Array.isArray(row.missing)) return reply(blocked('changed'));
      if (row.status==='revoked' || (kind==='reminder' || (kind==='followup' && row.request)) &&
          (!row.request || !row.missing.length || row.status==='complete')) return reply(blocked('changed'));
      const from='+'+row.line, to=row.phone, message=template(kind,row);
      const snapshot=digest(JSON.stringify([user.id,lead,route.targetId,from,to,kind,row.request,row.status,
        row.expires,message,Boolean(supplied)]));
      if (action==='preview') return reply({status:'ready',from,to,message,snapshot});
      if (input.snapshot!==snapshot) return reply(blocked('changed'));

      // Recheck the live member assignment before issuing or renewing a link.
      const apiKey=await secret('onoff_api_'+row.installation);
      if (!apiKey || !row.email || !row.member ||
          await contactApi(apiKey,fetcher,pause).verify(row.line,row.email)!==row.member)
        return reply(blocked('line'));
      const claim=await gate('reserve',row.request,supplied?digest(supplied):null);
      if (!claim.ok) return reply(blocked(claim.error));
      reserved=true;
      let id=row.request, access=supplied;
      if (!access) {
        const renew=!!id && row.status!=='complete';
        const [issued]=renew
          ? await db('rpc/renew_client_document_request_link',{p_request_id:id},true)
          : await db('rpc/create_client_document_request',{p_lead_id:lead},true);
        if (!issued || !isId(issued.request_id) || (renew && issued.request_id!==id)
            || typeof issued.access_token!=='string' || !token.test(issued.access_token)) throw new Error('Link unavailable');
        id=issued.request_id;
        access=issued.access_token;
      }
      const bound=await gate('bind',id,digest(access));
      if (!bound.ok) throw new Error('Link changed');
      // At most one outbound POST. Even a 2xx is just a submission.
      attempted=true;
      const response=await fetcher(route.hook,{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(8500),
        headers:{'Content-Type':'application/json','x-make-apikey':route.key},
        body:JSON.stringify({from,to,message:message.replace('[lien privé]',portal+access)}),
      });
      const state=response.ok?'submitted':'unknown';
      await db(record+'&state=eq.dispatching',{state},false,'PATCH').catch(()=>{});
      return reply({status:state});
    } catch {
      if (reserved) {
        const stage=attempted?'dispatching':'reserved';
        await db(record+'&state=eq.'+stage,{state:attempted?'unknown':'cancelled'},false,'PATCH').catch(()=>{});
      }
      return reply(attempted ? {status:'unknown'} : blocked('unavailable'));
    }
  };
}
