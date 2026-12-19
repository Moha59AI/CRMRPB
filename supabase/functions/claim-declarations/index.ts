import { createClient } from 'npm:@supabase/supabase-js@2.58.0';
import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';
import { answersFor, clean, normalizedPhone, sameClient, uuid } from './validation.mjs';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const bucket = 'claim_declaration_packets';
const leadColumns = 'id,first_name,last_name,phone,contact_id,vehicle_registration,vehicle_make,vehicle_model,insurance,insurance_claim_number';
const packetFields = 'id,workspace_id,lead_ids,snapshot,answers,expires_at,signed_at,revoked_at,created_at';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization,x-client-info,apikey,content-type', 'Access-Control-Allow-Methods': 'POST,OPTIONS', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
const bytesHex = (bytes: Uint8Array) => Array.from(bytes, v => v.toString(16).padStart(2, '0')).join('');
const hash = async (token: string) => bytesHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))));
const fail = (message: string, status = 400) => { throw new Response(JSON.stringify({ error: message }), { status, headers: { ...cors, 'Content-Type': 'application/json' } }); };
const validToken = (token: unknown): token is string => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
const parisDate = () => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function readBody(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return fail('Requête vide.');
  const decoder = new TextDecoder();
  let length = 0, text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 65536) { await reader.cancel(); return fail('Requête trop volumineuse.', 413); }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* malformed input */ }
  return fail('Requête invalide.');
}

async function staff(req: Request) {
  const match = req.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i);
  if (!match) return fail('Connectez-vous au CRM.', 401);
  const { data: { user }, error } = await db.auth.getUser(match[1]);
  if (error || !user) return fail('Connectez-vous au CRM.', 401);
  const { data } = await db.from('profiles').select('workspace_id,role').eq('id', user.id).maybeSingle();
  if (!data?.workspace_id || data.role !== 'admin') return fail('Réservé aux administrateurs.', 403);
  return { workspace: data.workspace_id as string, user: user.id };
}

async function getAnchor(workspace: string, id: unknown) {
  if (!uuid(id)) return fail('Dossier invalide.');
  const { data, error } = await db.from('leads').select(leadColumns).eq('workspace_id', workspace).eq('id', id).is('archived_at',null).maybeSingle();
  if (error) throw error;
  if (!data) return fail('Dossier inaccessible.', 404);
  return data;
}

const safeCase = (r: Record<string, unknown>) => ({
  id: r.id as string,
  registration: clean(r.vehicle_registration, 25),
  vehicle: [clean(r.vehicle_make, 60), clean(r.vehicle_model, 80)].filter(Boolean).join(' '),
  insurance: clean(r.insurance, 120),
  claim: clean(r.insurance_claim_number, 70),
});
type Case = ReturnType<typeof safeCase>;
type Snapshot = { declarant: string; circumstance: string; cases: Case[] };
type SignedEntry = {id:string; place:string; date:string; time:string; strokes:number[][][]};
type Packet = { id: string; snapshot: Snapshot; answers: SignedEntry[] | null; expires_at: string; signed_at: string | null; revoked_at: string | null; created_at: string };

async function packetFor(token: unknown): Promise<Packet> {
  if (!validToken(token)) return fail('Lien invalide ou expiré.', 404);
  const { data,error } = await db.from(bucket).select(packetFields).eq('token_hash', await hash(token)).is('revoked_at',null).gt('expires_at',new Date().toISOString()).maybeSingle();
  if (error) throw error;
  if (!data) return fail('Lien invalide ou expiré.', 404);
  return data as Packet;
}

async function pdf(packet: Packet, lead: unknown) {
  const item = packet.snapshot.cases.find(x=>x.id === lead);
  const answer = packet.answers?.find(x=>x.id === lead);
  if (!item || !answer || !packet.signed_at) return fail('Déclaration signée indisponible.', 404);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(.12,.19,.16);
  const printable = (str: string) => [...str].map(c=>{try {font.encodeText(c); return c;} catch {return '?';}}).join('');
  let y = 787;
  function draw(str: string, size=12, emphasis=false) {
    const selected = emphasis ? bold : font;
    const lines: string[] = [];
    let line = '';
    for (const chr of printable(str)) {
      if (selected.widthOfTextAtSize(line + chr, size) > 492) { lines.push(line); line = ''; }
      line += chr;
    }
    lines.push(line);
    for(const l of lines){page.drawText(l, {x: 50,y,size,font:selected,color:ink});y -= size+7;}
  }
  draw('RELAIS PARE-BRISE',12,true);
  y -= 13;
  draw('Déclaration circonstanciée de sinistre',22,true);
  y -= 22;
  draw('Déclarant : ' + packet.snapshot.declarant);
  draw('Véhicule : ' + (item.vehicle || 'non renseigné') + ' • ' + item.registration);
  if (item.insurance) draw('Assureur : ' + item.insurance);
  if (item.claim) draw('Référence sinistre : ' + item.claim);
  draw('Vitrage touché : Pare-brise');
  y -= 12;
  draw('Date du sinistre : ' + answer.date.split('-').reverse().join('/') + ' à ' + answer.time);
  draw('Lieu : ' + answer.place);
  y -= 8;
  draw('Circonstances',13,true);
  draw(packet.snapshot.circumstance);
  y -= 16;
  draw('Je confirme l’exactitude des informations de cette déclaration.');
  draw('Signé le ' + new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Paris'}).format(new Date(packet.signed_at)) + ' (heure de Paris)');
  draw('Signature du déclarant',12,true);
  const top = y - 10;
  page.drawRectangle({ x:50, y:top-97, width:365,height:97,borderWidth:1,borderColor:rgb(.80,.84,.82) });
  for (const stroke of answer.strokes) {
    for(let i=1;i<stroke.length;i++) {
      const [x0,y0]=stroke[i-1], [x1,y1]=stroke[i];
      if (x0===x1 && y0===y1) continue;
      page.drawLine({ start:{x:57+x0*.35,y:top-7-y0*.083}, end:{x:57+x1*.35,y:top-7-y1*.083}, thickness:1.6,color:ink });
    }
  }
  y=top-126;
  draw('Document ' + packet.id + ' / ' + item.registration,9);
  return { filename: 'declaration-' + item.registration.replace(/[^a-z0-9-]/gi,'') + '.pdf', base64: await doc.saveAsBase64() };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null,{status:204,headers:cors});
  if (req.method !== 'POST') return json({error:'Méthode non autorisée.'},405);
  try {
    const b = await readBody(req);
    if (['read','sign','pdf'].includes(b.action)) {
      const p = await packetFor(b.token);
      if (b.action === 'read') return json({ declaration:p.snapshot, expires_at:p.expires_at, signed_at:p.signed_at });
      if (b.action === 'pdf') return json(await pdf(p,b.lead_id));
      if (p.signed_at) return fail('Déclaration déjà signée.',409);
      let answers;
      try { answers = answersFor(b.entries,p.snapshot.cases,parisDate()); } catch {return fail('Vérifiez le lieu, la date, l’heure et la signature pour chaque véhicule.');}
      const now = new Date().toISOString();
      const { data,error } = await db.from(bucket).update({answers,signed_at:now}).eq('id',p.id)
        .eq('token_hash',await hash(b.token)).is('signed_at',null).is('revoked_at',null).gt('expires_at',now).select('signed_at').maybeSingle();
      if (error) throw error;
      if (!data) return fail('Ce lien a expiré ou la déclaration est déjà signée.',409);
      return json(data);
    }
    const a=await staff(req);
    const lead=await getAnchor(a.workspace,b.lead_id);
    if (b.action === 'list') {
      const { data,error } = await db.from(bucket).select('id,created_at,expires_at,revoked_at,signed_at,snapshot').eq('workspace_id',a.workspace).contains('lead_ids',[lead.id]).order('created_at',{ascending:false}).limit(12);
      if (error) throw error;
      return json({ packets:(data??[]).map(({snapshot,...rest})=>({...rest,cases:(snapshot as Snapshot).cases.map(({id,registration})=>({id,registration}))})) });
    }
    if (b.action === 'staff_pdf' || b.action === 'revoke') {
      if (!uuid(b.packet_id)) return fail('Lien invalide.');
      const query=db.from(bucket);
      if(b.action === 'revoke'){
        const { data,error }=await query.update({revoked_at:new Date().toISOString()}).eq('id',b.packet_id).eq('workspace_id',a.workspace).contains('lead_ids',[lead.id]).is('signed_at',null).is('revoked_at',null).select('id').maybeSingle();
        if(error) throw error;
        if(!data) return fail('Lien introuvable ou déjà signé.',409);
        return json(data);
      }
      const { data,error }=await query.select(packetFields).eq('id',b.packet_id).eq('workspace_id',a.workspace).contains('lead_ids',[lead.id]).maybeSingle();
      if(error) throw error;
      if(!data) return fail('Déclaration inaccessible.',404);
      return json(await pdf(data as Packet,lead.id));
    }
    if (b.action !== 'create') return fail('Action inconnue.');
    const circumstance=clean(b.circumstance,280);
    const declarant=[clean(lead.first_name,100),clean(lead.last_name,100)].filter(Boolean).join(' ');
    if(!circumstance||!declarant||!safeCase(lead).registration) return fail('Renseignez le déclarant, l’immatriculation et les circonstances.');
    const items=[safeCase(lead)];
    if (b.second_registration) {
      const reg=clean(b.second_registration,25).toUpperCase().replace(/[^A-Z0-9]/g,'');
      if(!/^[A-Z]{2}\d{3}[A-Z]{2}$/.test(reg)||reg===items[0].registration.toUpperCase().replace(/[^A-Z0-9]/g,'')) return fail('La deuxième immatriculation doit être distincte, au format AB-123-CD.');
      const dashed=reg.slice(0,2)+'-'+reg.slice(2,5)+'-'+reg.slice(5);
      const { data,error }=await db.from('leads').select(leadColumns).eq('workspace_id',a.workspace).in('vehicle_registration',[reg,dashed,reg.toLowerCase(),dashed.toLowerCase()]).is('archived_at',null).limit(10);
      if(error) throw error;
      const matches=(data??[]).filter(x=>x.id!==lead.id&&sameClient(lead,x));
      if(matches.length!==1) return fail('Impossible d’identifier un seul deuxième dossier du même client.');
      items.push(safeCase(matches[0]));
    }
    if (!normalizedPhone(lead.phone) && !lead.contact_id) return fail('Vérifiez que le dossier est rattaché à un client.');
    const token=bytesHex(crypto.getRandomValues(new Uint8Array(32)));
    const { data,error } = await db.from(bucket).insert({workspace_id:a.workspace,lead_ids:items.map(x=>x.id), token_hash:await hash(token),snapshot:{declarant,circumstance,cases:items},created_by:a.user}).select('id,expires_at').single();
    if(error) throw error;
    return json({...data,token});
  } catch(error) {
    if(error instanceof Response) return error;
    console.error('claim-declarations:', (error as {code?:string})?.code ?? 'unexpected');
    return json({error:'Action indisponible. Réessayez sans recréer de lien.'},500);
  }
});
