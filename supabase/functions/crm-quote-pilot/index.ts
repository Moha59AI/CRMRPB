import { createClient } from 'npm:@supabase/supabase-js@2.58.0';
import { checkQuote } from '../_shared/quote-pilot.ts';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization, X-Client-Info, Apikey','Cache-Control':'no-store'};
const reply=(body:object,status=200)=>Response.json(body,{status,headers:cors});
const message=(text:string,status:number)=>reply({message:text},status);
const fields='id,data,version,state,onify_code,onify_total_ttc';
const disabled='Module devis non activé pour cet espace.';
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(req.method!=='POST')return message('Action non disponible.',405);
  const url=Deno.env.get('SUPABASE_URL')!;
  const admin=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const header=req.headers.get('Authorization')??'';
  if(!header.startsWith('Bearer '))return message('Connexion requise.',401);
  try{
    const {data:{user},error}=await admin.auth.getUser(header.slice(7));
    if(error||!user)return message('Reconnecte-toi au CRM.',401);
    const {data:role}=await admin.from('profiles').select('role,workspace_id').eq('id',user.id).maybeSingle();
    const scope=role?.workspace_id;
    if(role?.role!=='admin'||!scope||!uuid.test(scope))return message(disabled,403);
    const configured=Deno.env.get('ONIFY_QUOTES_PILOT_WORKSPACE');
    if(configured && configured!==scope)return message(disabled,403);
    const {data:ws}=await admin.from('workspaces').select('est_zone_test').eq('id',scope).maybeSingle();
    if(ws?.est_zone_test!==true)return message(disabled,403);
    const viewer=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:header}},auth:{persistSession:false}});
    const [actor,pilotAccess]=await Promise.all([viewer.rpc('utilisateur_effectif'),viewer.rpc('autorise_zone_test')]);
    if(pilotAccess.error||pilotAccess.data!==true)return message(disabled,403);
    if(actor.error||actor.data!==user.id)return message('Quitte la vue déléguée pour gérer les devis.',403);
    const raw=await req.text();
    if(raw.length>22000)return message('Le devis est trop volumineux.',413);
    const body=JSON.parse(raw);
    if(!body||!uuid.test(body.leadId??''))return message('Fiche client introuvable.',404);
    const {data:lead}=await admin.from('leads').select('id,contact_id,archived_at').eq('id',body.leadId).eq('workspace_id',scope).maybeSingle();
    if(!lead||lead.archived_at)return message('Fiche client introuvable.',404);
    const db=admin.from('crm_quote_drafts');
    const remoteEnabled=configured===scope && Deno.env.get('ONIFY_QUOTES_PILOT_ALLOW_PUSH')==='true';
    const contact=lead.contact_id
      ? (await admin.from('contacts').select('onify_customer_id').eq('id',lead.contact_id).eq('workspace_id',scope).maybeSingle()).data
      : null;
    const external=Number(contact?.onify_customer_id);
    const contactReady=Number.isSafeInteger(external)&&external>0;
    if(body.action==='list'){
      const [drafts,imported]=await Promise.all([
        db.select(fields).eq('lead_id',lead.id).eq('workspace_id',scope).order('updated_at',{ascending:false}).limit(30),
        lead.contact_id?admin.from('quotes').select('id,quote_number,status,amount_ttc,onify_quote_id').eq('workspace_id',scope).eq('contact_id',lead.contact_id).not('onify_quote_id','is',null).order('created_at',{ascending:false}).limit(30):Promise.resolve({data:[],error:null}),
      ]);
      if(drafts.error||imported.error)return message('Impossible de charger les devis.',503);
      const synced=new Set(drafts.data?.map(x=>x.onify_code).filter(Boolean));
      return reply({drafts:drafts.data??[],imported:(imported.data??[]).filter(q=>!synced.has(q.quote_number)),contactReady,previewOnly:!remoteEnabled});
    }
    if(body.action==='save'){
      let data;
      try{data=checkQuote(body.draft).draft;}catch(err){return message(err instanceof Error?err.message:'Brouillon invalide.',422);}
      if(body.id==null){
        const {data:row,error}=await db.insert({workspace_id:scope,lead_id:lead.id,created_by:user.id,data}).select(fields).single();
        if(error)return message('Le brouillon n’a pas pu être enregistré.',503);
        return reply({draft:row});
      }
      if(!uuid.test(body.id)||!Number.isSafeInteger(body.version)||body.version<1)return message('Rouvre le brouillon pour le modifier.',409);
      const edit=await db.update({data,version:body.version+1,updated_at:new Date().toISOString()})
        .eq('id',body.id).eq('lead_id',lead.id).eq('workspace_id',scope).eq('version',body.version).eq('state','local').select(fields).maybeSingle();
      if(edit.error||!edit.data)return message('Ce brouillon a changé. Ferme-le et rouvre sa version la plus récente.',409);
      return reply({draft:edit.data});
    }
    if(body.action!=='push')return message('Action non disponible.',400);
    if(!remoteEnabled)return message('Envoi vers Onify désactivé dans la Zone de test.',403);
    if(!contactReady)return message('Rattache d’abord le bon contact Onify.',409);
    if(!uuid.test(body.id??'')||!Number.isSafeInteger(body.version)||body.version<1)return message('Enregistre d’abord le brouillon.',409);
    const filters={id:body.id,workspace_id:scope,lead_id:lead.id};
    const local=await db.select(fields).match(filters).maybeSingle();
    if(local.error||!local.data||local.data.version!==body.version||local.data.state!=='local')return message('Brouillon déjà traité ou modifié. Recharge la fiche.',409);
    const payload=checkQuote(local.data.data);
    const {data:secret}=await admin.rpc('vault_read_secret',{secret_name:'onify_api_key_'+scope});
    if(typeof secret!=='string'||!secret)return message('Aucune clé Onify n’est configurée pour cet espace de test.',409);
    const call=(path:string,method='GET',data?:object)=>fetch('https://app.onify.fr/api'+path,{method,headers:{Authorization:'Bearer '+secret,Accept:'application/json',...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined,redirect:'error',signal:AbortSignal.timeout(10000)});
    // The test must target a distinct Onify test company, never the main business.
    const expected=Deno.env.get('ONIFY_QUOTES_EXPECTED_TEST_COMPANY_ID');
    if(!expected||!/^\d+$/.test(expected)||expected==='444')return message('Une société Onify de test distincte est requise.',409);
    const info=await call('/v1/tokens/test');
    const tokenBody=await info.json().catch(()=>({}));
    const k=tokenBody?.data??tokenBody;
    if(!info.ok||String(k.company_id??k.company?.id??'')!==expected)return message('La clé ne correspond pas à la société Onify de test.',409);
    const locked=await db.update({state:'sending',version:body.version+1,updated_at:new Date().toISOString(),onify_contact_id:String(external)})
      .match(filters).eq('version',body.version).eq('state','local').select(fields).maybeSingle();
    if(!locked.data||locked.error)return message('Une autre demande traite déjà ce brouillon.',409);
    const advance=(state:string,details:Record<string,string|number|null>={})=>db.update({state,...details,updated_at:new Date().toISOString()})
      .match(filters).eq('state','sending').eq('version',body.version+1).select(fields).maybeSingle();
    try{
      const answer=await call('/billing/quotes','POST',{contact_id:external,...payload.onify});
      const json=await answer.json().catch(()=>({}));
      if([400,401,403,422].includes(answer.status)&&json.success===false){
        const restored=await advance('local');
        if(!restored.data)return message('Vérifie le brouillon dans Onify avant toute nouvelle tentative.',409);
        return reply({draft:restored.data,message:'Onify a refusé la création ('+answer.status+'). Vérifie le contact ou les lignes.'});
      }
      const q=json.data?.quote??json.data??json.quote??json;
      const id=Number(q.quote_id??q.id), code=String(q.code??'');
      if(!answer.ok||!Number.isSafeInteger(id)||id<=0||!/^PROV-[a-zA-Z0-9-]{1,60}$/.test(code)){
        const review=await advance('review');
        return reply({draft:review.data,message:'Résultat incertain. Vérifie la liste Onify avant de refaire un devis.'});
      }
      const verify=await call('/billing/quotes/'+id);
      const read=await verify.json().catch(()=>({}));
      const confirmed=read.data?.quote??read.data??read.quote??read;
      const total=Number(confirmed.montant_ttc);
      const reliable=verify.ok&&String(confirmed.code)===code&&Number(confirmed.contact_id)===external
        &&['brouillon','draft'].includes(String(confirmed.statut??confirmed.status).toLowerCase())&&confirmed.signe!==true&&Number.isFinite(total);
      const saved=await advance(reliable?'synced':'review',{onify_id:String(id),onify_code:code,onify_total_ttc:reliable?total:null});
      if(!saved.data||saved.error)return message('Onify a répondu, mais le CRM n’a pas enregistré le résultat. Ne relance pas le devis.',409);
      return reply({draft:saved.data,message:reliable?'Brouillon Onify vérifié. Aucun document n’a été envoyé.':'Relis ce numéro dans Onify avant de continuer : '+code});
    }catch{
      const review=await advance('review');
      return reply({draft:review.data,message:'Réponse Onify non confirmée. Ne relance pas : vérifie la liste des devis.'});
    }
  }catch{return message('Le module devis n’a pas pu terminer cette action.',503);}
});
