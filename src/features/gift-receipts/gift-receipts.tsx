import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/auth-context';
import { SigningPad } from '@/features/claim-declarations/claim-declarations';
import { supabase } from '@/lib/supabase';

type Snapshot={beneficiaire:string;vehicle:string;registration:string;filename:string};
type Packet={id:string;snapshot:Snapshot;created_at:string;expires_at:string;signed_at:string|null;revoked_at:string|null};
type Receipt=Pick<Packet,'snapshot'|'signed_at'|'expires_at'>&{document_sha256:string;original_pdf:string};
async function invoke<T>(body:Record<string,unknown>):Promise<T>{
  const {data,error}=await supabase.functions.invoke('gift-receipts',{body});
  if(error){
    const res=(error as {context?:Response}).context;
    const detail=res?await res.json().catch(()=>null):null;
    throw new Error(detail?.error||'Service de signature indisponible.');
  }
  return data as T;
}
function download(name:string,base64:string){
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.rel='noopener';a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),120000);
}
async function pdf(body:Record<string,unknown>){
  const r=await invoke<{filename:string;base64:string}>(body);
  download(r.filename,r.base64);
}
async function encodeFile(file:File){
  const bytes=new Uint8Array(await file.arrayBuffer());let binary='';
  for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return btoa(binary);
}
export function GiftReceiptPage(){
  const token=useLocation().hash.slice(1);
  return <ReceiptForm key={token} token={token}/>;
}
function ReceiptForm({token}:{token:string}){
  const query=useQuery({queryKey:['gift-receipt',token],queryFn:()=>invoke<Receipt>({action:'read',token}),retry:false,gcTime:0,refetchOnWindowFocus:false});
  const [opened,setOpened]=useState(false),[accept,setAccept]=useState(false),[condition,setCondition]=useState('unspecified');
  const [accessories,setAccessories]=useState(false),[reservations,setReservations]=useState(''),[strokes,setStrokes]=useState<number[][][]>([]),[message,setMessage]=useState('');
  const [signed,setSigned]=useState(false);
  const r=query.data;
  const done=signed||Boolean(r?.signed_at);
  const sign=useMutation({mutationFn:()=>invoke({action:'sign',token,document_sha256:r!.document_sha256,accept,condition,accessories,reservations,strokes}),
    onSuccess:()=>{setSigned(true);setStrokes([]);setMessage('');},onError:e=>{setMessage(e.message);void query.refetch();}});
  useEffect(()=>{
    const tag=document.createElement('meta');tag.name='referrer';tag.content='no-referrer';document.head.append(tag);
    return()=>tag.remove();
  },[]);
  return <main className="min-h-screen bg-slate-100 px-4 py-8 text-slate-900">
    <div className="mx-auto max-w-xl">
      <p className="text-sm font-bold text-emerald-800">RELAIS PARE-BRISE</p>
      <h1 className="mt-2 text-2xl font-bold">Bon de remise de cadeau</h1>
      {query.isPending&&<p role="status" className="mt-4">Ouverture du bon…</p>}
      {query.isError&&!r&&<p role="alert" className="mt-4">{query.error.message}</p>}
      {r&&<form className="mt-4 grid gap-4 rounded-xl border border-slate-300 bg-white p-4" onSubmit={e=>{e.preventDefault();if(!done&&opened&&accept&&strokes.length&&!sign.isPending)sign.mutate();}}>
        <div><p className="font-semibold">{r.snapshot.beneficiaire}</p><p>{r.snapshot.vehicle} · {r.snapshot.registration}</p></div>
        {done?<><p role="status" className="font-medium text-emerald-800">Votre bon signé est enregistré dans votre dossier.</p>
          <Button type="button" onClick={()=>pdf({action:'pdf',token}).catch(e=>setMessage(e.message))}>Télécharger mon bon signé (PDF)</Button></>:<>
          <p>Consultez le document complet, vérifiez le cadeau reçu et signez uniquement si vous l’avez reçu.</p>
          <Button type="button" variant="outline" onClick={()=>{download(r.snapshot.filename,r.original_pdf);setOpened(true);}}>Consulter le bon de remise (PDF)</Button>
          <label className="text-sm">État de la boîte<select className="mt-1 block w-full min-h-11 rounded-md border border-slate-400 bg-white px-2 text-base" value={condition} onChange={e=>setCondition(e.target.value)} disabled={sign.isPending}>
            <option value="unspecified">Non précisé</option><option value="sealed">Fermée</option><option value="open">Ouverte</option>
          </select></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={accessories} disabled={sign.isPending} onChange={e=>setAccessories(e.target.checked)}/>J’ai vérifié les accessoires.</label>
          <label className="text-sm">Réserves éventuelles<textarea className="mt-1 block w-full rounded-md border border-slate-400 p-2 text-base" maxLength={500} value={reservations} disabled={sign.isPending} onChange={e=>setReservations(e.target.value)}/></label>
          <SigningPad strokes={strokes} onChange={setStrokes} disabled={sign.isPending}/>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" required checked={accept} disabled={!opened||sign.isPending} onChange={e=>setAccept(e.target.checked)}/>Je confirme avoir lu le bon de remise, avoir reçu le cadeau indiqué et accepter de signer électroniquement ce document. Mes garanties légales restent applicables.</label>
          <Button type="submit" className="min-h-11" disabled={!opened||!accept||!strokes.length||sign.isPending}>{sign.isPending?'Enregistrement…':'Signer et transmettre au centre'}</Button>
          <p className="text-xs text-slate-600">Le bon signé est uniquement conservé dans votre dossier Relais Pare-Brise. Aucun envoi à l’assurance.</p>
        </>}
        {message&&<p role="alert" className="text-sm text-red-700">{message}</p>}
      </form>}
    </div>
  </main>;
}
export function GiftReceiptStaffPanel({leadId}:{leadId:string}){
  const {profile}=useAuth();
  return profile?.role==='admin'?<AdminPanel key={leadId} leadId={leadId}/>:null;
}
function AdminPanel({leadId}:{leadId:string}){
  const [file,setFile]=useState<File|null>(null),[url,setUrl]=useState(''),[message,setMessage]=useState('');
  const qc=useQueryClient();
  const key=['gift-receipt-packets',leadId];
  const query=useQuery({queryKey:key,queryFn:()=>invoke<{packets:Packet[]}>({action:'list',lead_id:leadId}),retry:false,refetchInterval:15000});
  const refresh=()=>qc.invalidateQueries({queryKey:key});
  const create=useMutation({mutationFn:async()=>{
    if(!file||file.size>1000000||!file.name.toLowerCase().endsWith('.pdf'))throw new Error('Choisissez le bon de remise PDF (1 Mo maximum).');
    return invoke<{token:string;expires_at:string}>({action:'create',lead_id:leadId,filename:file.name,original_pdf:await encodeFile(file)});
  },onSuccess:async r=>{setUrl(location.origin+'/signature-cadeau#'+r.token);setMessage('Lien privé prêt à envoyer au client.');setFile(null);await refresh();},onError:e=>setMessage(e.message)});
  const revoke=useMutation({mutationFn:(packet_id:string)=>invoke({action:'revoke',lead_id:leadId,packet_id}),onSuccess:async()=>{setUrl('');setMessage('Lien révoqué.');await refresh();},onError:e=>setMessage(e.message)});
  return <section className="space-y-3 rounded-xl border border-border bg-card p-4">
    <h3 className="font-semibold">Bon de remise de cadeau · Signature électronique</h3>
    <p className="text-sm text-muted-foreground">Ajoutez le bon PDF du bénéficiaire avant de créer son lien privé (7 jours). Aucun SMS automatique.</p>
    {query.isError?<p role="alert">Service de signature indisponible.</p>:<form className="grid gap-2" onSubmit={e=>{e.preventDefault();setMessage('');create.mutate();}}>
      <label className="text-sm">Bon de remise (PDF)<input aria-label="Bon de remise PDF" className="mt-1 block w-full text-sm" type="file" accept=".pdf,application/pdf" disabled={create.isPending} onChange={e=>setFile(e.currentTarget.files?.[0]??null)}/></label>
      {file&&<p className="text-xs">Document sélectionné : {file.name}</p>}
      <Button type="submit" disabled={!file||create.isPending||query.isPending}>{create.isPending?'Création…':'Créer le lien de signature du cadeau'}</Button>
    </form>}
    {url&&<div className="grid gap-2"><input aria-label="Lien privé du bon de remise" className="w-full rounded-md border border-border bg-background px-2 py-2 text-sm" value={url} readOnly/>
      <Button variant="outline" onClick={()=>navigator.clipboard.writeText(url).then(()=>setMessage('Lien copié.')).catch(()=>setMessage('Copiez le lien manuellement.'))}>Copier le lien pour SMS</Button>
    </div>}
    {message&&<p role="status" className="text-sm">{message}</p>}
    {(query.data?.packets??[]).map(p=><div key={p.id} className="space-y-2 border-t border-border pt-3">
      <p className="break-all text-sm font-medium">{p.snapshot.filename}</p>
      <p className="text-sm">{p.signed_at?'Signé':p.revoked_at?'Révoqué':Date.parse(p.expires_at)<=Date.now()?'Expiré':'En attente de signature'}</p>
      <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={()=>pdf({action:'staff_original',lead_id:leadId,packet_id:p.id}).catch(e=>setMessage(e.message))}>PDF original</Button>
        {p.signed_at?<Button variant="outline" size="sm" onClick={()=>pdf({action:'staff_pdf',lead_id:leadId,packet_id:p.id}).catch(e=>setMessage(e.message))}>PDF signé</Button>:!p.revoked_at&&Date.parse(p.expires_at)>Date.now()&&<Button variant="outline" size="sm" disabled={revoke.isPending} onClick={()=>{if(window.confirm('Révoquer ce lien privé ?'))revoke.mutate(p.id);}}>Révoquer le lien</Button>}
      </div>
    </div>)}
  </section>;
}
