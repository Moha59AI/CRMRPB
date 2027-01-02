import { createClient } from 'npm:@supabase/supabase-js@2.58.0';
import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';
import { clean, uuid, validToken, receiptAnswer } from './validation.mjs';

const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
const table='gift_receipt_packets';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,x-client-info,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:cors});
const fail=(message:string,status=400):never=>{throw json({error:message},status);};
const hex=(bytes:Uint8Array)=>Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
const hash=async(bytes:Uint8Array)=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
const tokenHash=(token:string)=>hash(new TextEncoder().encode(token));
const metadata='id,lead_id,snapshot,document_sha256,created_at,expires_at,signed_at,revoked_at';
type Packet={id:string;lead_id:string;snapshot:{beneficiaire:string;vehicle:string;registration:string;filename:string};document_sha256:string;original_pdf:string;signed_pdf:string|null;signed_at:string|null;expires_at:string;revoked_at:string|null};
async function readBody(req:Request){
  const reader=req.body?.getReader();
  if(!reader)fail('Requête vide.');
  const decoder=new TextDecoder();let length=0,text='';
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>1500000){await reader.cancel();fail('PDF trop volumineux.',413);}text+=decoder.decode(value,{stream:true});}
  try{const b=JSON.parse(text+decoder.decode());if(b&&typeof b==='object'&&!Array.isArray(b))return b;}catch{/* invalid */}
  return fail('Requête invalide.');
}
async function staff(req:Request,leadId:unknown){
  if(!uuid(leadId))fail('Dossier invalide.');
  const token=req.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if(!token)fail('Connectez-vous au CRM.',401);
  const {data:{user},error}=await db.auth.getUser(token);
  if(error||!user)fail('Connectez-vous au CRM.',401);
  const {data:profile}=await db.from('profiles').select('workspace_id,role').eq('id',user.id).maybeSingle();
  if(!profile?.workspace_id||profile.role!=='admin')fail('Réservé aux administrateurs.',403);
  const {data:lead,error:leadError}=await db.from('leads').select('id,first_name,last_name,vehicle_make,vehicle_model,vehicle_registration').eq('workspace_id',profile.workspace_id).eq('id',leadId).is('archived_at',null).maybeSingle();
  if(leadError)throw leadError;if(!lead)fail('Dossier inaccessible.',404);
  return {workspace:profile.workspace_id,user:user.id,lead};
}
async function packetFor(token:unknown){
  if(!validToken(token))fail('Lien invalide ou expiré.',404);
  const {data,error}=await db.from(table).select(metadata+',original_pdf,signed_pdf').eq('token_hash',await tokenHash(token as string)).is('revoked_at',null).gt('expires_at',new Date().toISOString()).maybeSingle();
  if(error)throw error;if(!data)fail('Lien invalide ou expiré.',404);
  return data as Packet;
}
function decode(v:string){return Uint8Array.from(atob(v),c=>c.charCodeAt(0));}
async function validPdf(b64:unknown){
  if(typeof b64!=='string'||b64.length>1400000||!/^([A-Za-z0-9+/]+={0,2})$/.test(b64))fail('Choisissez un PDF de 1 Mo maximum.');
  try{
    const bytes=decode(b64);
    if(bytes.length>1000000||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')fail('Fichier PDF invalide.');
    const doc=await PDFDocument.load(bytes);
    if(doc.getPageCount()<1||doc.getPageCount()>10)fail('PDF de 1 à 10 pages uniquement.');
    // Receipts are static PDFs, not forms, scripts or embedded files.
    const raw=new TextDecoder('latin1').decode(bytes);
    if(/\/(?:JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA|AcroForm)\b/.test(raw))fail('Le PDF doit être un document statique.');
    return bytes;
  }catch(e){if(e instanceof Response)throw e;return fail('PDF illisible.');}
}
async function signedPdf(packet:Packet,answer:ReturnType<typeof receiptAnswer>,now:string){
  const doc=await PDFDocument.load(decode(packet.original_pdf));
  const p=doc.addPage([595.28,841.89]),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const ink=rgb(.10,.19,.15);let y=789;
  const printable=(s:string)=>[...s].map(c=>{try{font.encodeText(c);return c;}catch{return '?';}}).join('');
  function draw(str:string,size=12,em=false){
    const f=em?bold:font;let line='';const lines:string[]=[];
    for(const c of printable(str)){if(f.widthOfTextAtSize(line+c,size)>490){lines.push(line);line='';}line+=c;}lines.push(line);
    for(const l of lines){p.drawText(l,{x:50,y,size,font:f,color:ink});y-=size+7;}
  }
  draw('RELAIS PARE-BRISE',12,true);y-=12;draw('Signature du bon de remise de cadeau',21,true);y-=16;
  draw('Bénéficiaire : '+packet.snapshot.beneficiaire);
  draw('Véhicule : '+packet.snapshot.vehicle+' • '+packet.snapshot.registration);
  draw('Document original : '+packet.snapshot.filename,10);y-=8;
  draw('État : '+({sealed:'Boîte fermée',open:'Boîte ouverte',unspecified:'Non précisé'}[answer.condition]||'Non précisé'));
  draw('Accessoires : '+(answer.accessories?'Vérifiés par le bénéficiaire':'Non attestés'));
  draw('Réserves : '+(answer.reservations||'Aucune réserve renseignée'));
  y-=8;draw('Je confirme avoir lu le bon de remise joint, avoir reçu le cadeau indiqué et accepter de signer électroniquement ce document. Cette signature ne vaut pas renonciation à mes garanties légales.');
  y-=12;draw('Signé le '+new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Paris'}).format(new Date(now))+' (heure de Paris)',11,true);
  const top=y-8;p.drawRectangle({x:50,y:top-100,width:370,height:100,borderColor:rgb(.8,.84,.82),borderWidth:1});
  for(const s of answer.strokes)for(let i=1;i<s.length;i++){
    const [x0,y0]=s[i-1],[x1,y1]=s[i];if(x0===x1&&y0===y1)continue;
    p.drawLine({start:{x:57+x0*.354,y:top-7-y0*.086},end:{x:57+x1*.354,y:top-7-y1*.086},thickness:1.6,color:ink});
  }
  y=top-126;draw('Référence de signature : '+packet.id,9);draw('Empreinte SHA-256 du PDF original :',9);draw(packet.document_sha256,8);
  return await doc.saveAsBase64();
}
Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(req.method!=='POST')return json({error:'Méthode non autorisée.'},405);
  try{
    const b=await readBody(req);
    if(['read','sign','pdf'].includes(b.action)){
      const p=await packetFor(b.token);
      if(b.action==='read')return json({snapshot:p.snapshot,document_sha256:p.document_sha256,original_pdf:p.original_pdf,signed_at:p.signed_at,expires_at:p.expires_at});
      if(b.action==='pdf'){if(!p.signed_at||!p.signed_pdf)fail('Bon signé indisponible.',404);return json({filename:'signe-'+p.snapshot.filename,base64:p.signed_pdf});}
      if(p.signed_at)fail('Bon déjà signé.',409);
      let answer;try{answer=receiptAnswer(b,p.document_sha256);}catch{return fail('Vérifiez votre consentement et votre signature.');}
      const now=new Date().toISOString();const signed_pdf=await signedPdf(p,answer,now);
      const {data,error}=await db.from(table).update({answers:answer,signed_pdf,signed_at:now}).eq('id',p.id).eq('token_hash',await tokenHash(b.token)).is('signed_at',null).is('revoked_at',null).gt('expires_at',now).select('signed_at').maybeSingle();
      if(error)throw error;if(!data)fail('Lien expiré, révoqué ou déjà signé.',409);return json(data);
    }
    const a=await staff(req,b.lead_id);
    if(b.action==='list'){
      const {data,error}=await db.from(table).select(metadata).eq('workspace_id',a.workspace).eq('lead_id',a.lead.id).order('created_at',{ascending:false}).limit(20);
      if(error)throw error;return json({packets:data??[]});
    }
    if(['staff_pdf','staff_original','revoke'].includes(b.action)){
      if(!uuid(b.packet_id))fail('Référence invalide.');
      if(b.action==='revoke'){
        const {data,error}=await db.from(table).update({revoked_at:new Date().toISOString()}).eq('workspace_id',a.workspace).eq('lead_id',a.lead.id).eq('id',b.packet_id).is('signed_at',null).is('revoked_at',null).select('id').maybeSingle();
        if(error)throw error;if(!data)fail('Lien introuvable ou déjà signé.',409);return json(data);
      }
      const {data,error}=await db.from(table).select('snapshot,original_pdf,signed_pdf,signed_at').eq('workspace_id',a.workspace).eq('lead_id',a.lead.id).eq('id',b.packet_id).maybeSingle();
      if(error)throw error;if(!data)fail('Bon inaccessible.',404);
      if(b.action==='staff_pdf'){if(!data.signed_at||!data.signed_pdf)fail('Bon signé indisponible.',404);return json({filename:'signe-'+data.snapshot.filename,base64:data.signed_pdf});}
      return json({filename:data.snapshot.filename,base64:data.original_pdf});
    }
    if(b.action!=='create')fail('Action inconnue.');
    const bytes=await validPdf(b.original_pdf);
    const beneficiaire=[clean(a.lead.first_name,100),clean(a.lead.last_name,100)].filter(Boolean).join(' ');
    const registration=clean(a.lead.vehicle_registration,25);
    if(!beneficiaire||!registration)fail('Renseignez le bénéficiaire et l’immatriculation.');
    const filename=(clean(b.filename,100).replace(/[^a-zA-Z0-9_.-]/g,'_')||'bon-remise.pdf').replace(/\.pdf$/i,'')+'.pdf';
    const snapshot={beneficiaire,registration,vehicle:[clean(a.lead.vehicle_make,60),clean(a.lead.vehicle_model,80)].filter(Boolean).join(' '),filename};
    const token=hex(crypto.getRandomValues(new Uint8Array(32)));
    const {data,error}=await db.from(table).insert({workspace_id:a.workspace,lead_id:a.lead.id,snapshot,original_pdf:b.original_pdf,document_sha256:await hash(bytes),token_hash:await tokenHash(token),created_by:a.user}).select('id,expires_at').single();
    if(error)throw error;return json({...data,token});
  }catch(e){if(e instanceof Response)return e;console.error('gift-receipts:',(e as {code?:string})?.code??'unexpected');return json({error:'Action indisponible. Vérifiez le dossier avant de réessayer.'},500);}
});
