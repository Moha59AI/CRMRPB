import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';

type Points = number[][][];
type ClaimCase = { id: string; registration: string; vehicle: string; insurance: string; claim: string };
type Session = { declaration: { declarant: string; circumstance: string; cases: ClaimCase[] }; signed_at: string | null };
type Answer = { place: string; date: string; time: string; strokes: Points; accept: boolean };
type Packet = { id: string; created_at:string; expires_at:string; revoked_at:string|null; signed_at:string|null; cases: Pick<ClaimCase,'id'|'registration'>[] };
const blank = ():Answer => ({ place:'',date:'',time:'',strokes:[],accept:false });

async function invoke<T>(body: Record<string, unknown>):Promise<T> {
  const { data,error } = await supabase.functions.invoke('claim-declarations',{body});
  if (error) {
    const response = (error as { context?: Response }).context;
    const details = response ? await response.json().catch(()=>null) : null;
    throw new Error(details?.error || 'Le service de déclaration n’est pas disponible.');
  }
  return data as T;
}

async function download(body: Record<string,unknown>) {
  const r = await invoke<{base64:string;filename:string}>(body);
  const bytes = Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const link=document.createElement('a');
  link.href=url;link.download=r.filename;link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),2000);
}

export function SigningPad({strokes,onChange,disabled}:{strokes:Points;onChange:(s:Points)=>void;disabled:boolean}) {
  const surface = useRef<HTMLDivElement>(null);
  const active = useRef<string|null>(null);
  const paths = useRef<Points>([]);
  const latest = useRef({strokes,onChange,disabled});
  latest.current={strokes,onChange,disabled};

  function point(box:DOMRect,x:number,y:number){
    const scale=(offset:number,size:number)=>Math.round(Math.max(0,Math.min(1,offset/size))*1000);
    return [scale(x-box.left,box.width),scale(y-box.top,box.height)];
  }
  function begin(id:string,p:number[]){
    const {strokes,onChange,disabled}=latest.current;
    if(disabled || active.current!==null || strokes.length>=40 || strokes.flat().length>=1100)return false;
    active.current=id;
    paths.current=[...strokes,[p]];
    onChange(paths.current);
    return true;
  }
  function extend(id:string,p:number[]){
    const {onChange,disabled}=latest.current;
    if(disabled || active.current!==id || paths.current.flat().length>=1100)return;
    const prev=paths.current.at(-1)!;
    const last=prev.at(-1)!;
    if(Math.abs(p[0]-last[0])+Math.abs(p[1]-last[1])<3)return;
    paths.current=[...paths.current.slice(0,-1),[...prev,p]];
    onChange(paths.current);
  }
  function finish(id:string){
    if(active.current===id)active.current=null;
  }

  useEffect(()=>{
    const pad=surface.current;
    if(!pad)return;
    // Lock scrolling only for a gesture that starts on this pad. Use native
    // non-passive listeners so mobile WebKit can cancel the browser gesture.
    let lockedTouch:number|null=null;
    const start=(event:TouchEvent)=>{
      if(latest.current.disabled)return;
      if(event.cancelable)event.preventDefault();
      if(lockedTouch!==null)return;
      const t=event.changedTouches[0];
      if(!t)return;
      lockedTouch=t.identifier;
      begin('touch:'+t.identifier,point(pad.getBoundingClientRect(),t.clientX,t.clientY));
    };
    const move=(event:TouchEvent)=>{
      if(lockedTouch===null)return;
      if(event.cancelable)event.preventDefault();
      const t=Array.from(event.changedTouches).find(touch=>touch.identifier===lockedTouch);
      if(t)extend('touch:'+t.identifier,point(pad.getBoundingClientRect(),t.clientX,t.clientY));
    };
    const stop=(event:TouchEvent)=>{
      if(lockedTouch!==null && Array.from(event.changedTouches).some(t=>t.identifier===lockedTouch)){
        finish('touch:'+lockedTouch);
        lockedTouch=null;
      }
    };
    pad.addEventListener('touchstart',start,{passive:false});
    pad.addEventListener('touchmove',move,{passive:false});
    pad.addEventListener('touchend',stop);
    pad.addEventListener('touchcancel',stop);
    return ()=>{
      pad.removeEventListener('touchstart',start);
      pad.removeEventListener('touchmove',move);
      pad.removeEventListener('touchend',stop);
      pad.removeEventListener('touchcancel',stop);
    };
  },[]);

  function startPointer(e:PointerEvent<HTMLDivElement>){
    // Touch is handled above; pointer input remains available for a mouse or pen.
    if(e.pointerType==='touch' || e.button!==0)return;
    if(begin('pointer:'+e.pointerId,point(e.currentTarget.getBoundingClientRect(),e.clientX,e.clientY))){
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  }
  function movePointer(e:PointerEvent<HTMLDivElement>){
    if(active.current!=='pointer:'+e.pointerId)return;
    extend('pointer:'+e.pointerId,point(e.currentTarget.getBoundingClientRect(),e.clientX,e.clientY));
  }
  function stopPointer(e:PointerEvent<HTMLDivElement>){finish('pointer:'+e.pointerId);}
  return <div>
    <p className="mb-1 text-sm font-medium">Signature manuscrite</p>
    <div ref={surface} aria-label="Zone de signature : signez au doigt ou à la souris" role="img"
      className="h-36 w-full overflow-hidden rounded-lg border border-slate-400 bg-slate-50"
      style={{touchAction:'none',userSelect:'none',WebkitUserSelect:'none',WebkitTouchCallout:'none'}}
      onPointerDown={startPointer} onPointerMove={movePointer} onPointerUp={stopPointer} onPointerCancel={stopPointer} onLostPointerCapture={stopPointer}
      onContextMenu={e=>e.preventDefault()}>
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true" className="pointer-events-none block h-full w-full">
        {strokes.map((line,i)=><polyline key={i} points={line.map(p=>p.join(',')).join(' ')} fill="none" stroke="#111827" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round"/>)}
      </svg>
    </div>
    <Button className="mt-1" type="button" variant="ghost" size="sm" disabled={disabled||!strokes.length} onClick={()=>{active.current=null;paths.current=[];onChange([]);}}>Effacer la signature</Button>
  </div>;
}

export function ClaimDeclarationPage(){
  const token=useLocation().hash.slice(1);
  return <ClaimDeclarationForm key={token} token={token}/>;
}
function ClaimDeclarationForm({token}:{token:string}){
  const lookup=useQuery({queryKey:['claim-declaration-session',token],queryFn:()=>invoke<Session>({action:'read',token}),retry:false,gcTime:0,staleTime:0,refetchOnWindowFocus:false});
  const [values,setValues]=useState<Record<string,Answer>>({});
  const [message,setMessage]=useState('');
  const [hasSigned,setHasSigned]=useState(false);
  const sign=useMutation({ mutationFn:()=>invoke({action:'sign',token,entries:lookup.data!.declaration.cases.map(item=>({ id:item.id,...(values[item.id]??blank()) }))}), onSuccess:()=>{setHasSigned(true);setValues({});setMessage('');}, onError:async(error)=>{setMessage(error.message);await lookup.refetch();} });
  const result=lookup.data;
  const signed=hasSigned || Boolean(result?.signed_at);
  useEffect(()=>{
    const tag=document.createElement('meta');
    tag.name='referrer';tag.content='no-referrer';document.head.append(tag);
    return ()=>{tag.remove();};
  },[]);
  const set=(id:string,next:Partial<Answer>)=>setValues(prev=>({...prev,[id]:{...(prev[id]??blank()),...next}}));
  const fieldClass='mt-1 w-full min-h-11 rounded-md border border-slate-400 bg-white px-3 text-base';
  return <main className="min-h-screen bg-slate-100 px-4 py-8 text-slate-900">
    <div className="mx-auto max-w-xl">
      <p className="mb-2 text-sm font-semibold text-emerald-800">RELAIS PARE-BRISE</p>
      <h1 className="text-2xl font-bold">Déclaration circonstanciée</h1>
      {lookup.isPending && <p className="mt-4">Ouverture de la déclaration…</p>}
      {lookup.isError && !result && <p role="alert" className="mt-4">{lookup.error.message}</p>}
      {result && <form className="mt-4 grid gap-4" onSubmit={(e:FormEvent)=>{e.preventDefault();if(!signed&&!sign.isPending){setMessage('');sign.mutate();}}}>
        <p>Déclarant : <strong>{result.declaration.declarant}</strong></p>
        {signed ? <>
          <p role="status">Les déclarations signées sont enregistrées.</p>
          {result.declaration.cases.map(item=><Button type="button" variant="outline" key={item.id} onClick={()=>download({action:'pdf',token,lead_id:item.id}).catch(e=>setMessage(e.message))}>Télécharger le PDF · {item.registration}</Button>)}
        </> : <>
          <p>Vérifiez les éléments préremplis, puis indiquez le lieu, la date et l’heure du bris pour chaque véhicule.</p>
          {result.declaration.cases.map(item=>{
            const value=values[item.id]??blank();
            return <section key={item.id} className="grid gap-3 rounded-xl border border-slate-300 bg-white p-4">
              <h2 className="font-semibold">{item.registration} · {item.vehicle}</h2>
              <p className="text-sm">Vitrage touché : Pare-brise<br/>Circonstances : {result.declaration.circumstance}</p>
              <label>Lieu du sinistre<input className={fieldClass} value={value.place} maxLength={160} placeholder="Autoroute, commune ou point de repère" required disabled={sign.isPending} onChange={e=>set(item.id,{place:e.target.value})}/></label>
              <div className="grid grid-cols-2 gap-3">
                <label>Date du sinistre<input className={fieldClass} type="date" value={value.date} required disabled={sign.isPending} onChange={e=>set(item.id,{date:e.target.value})}/></label>
                <label>Heure du sinistre<input className={fieldClass} type="time" value={value.time} required disabled={sign.isPending} onChange={e=>set(item.id,{time:e.target.value})}/></label>
              </div>
              <SigningPad strokes={value.strokes} disabled={sign.isPending} onChange={strokes=>set(item.id,{strokes})}/>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={value.accept} required disabled={sign.isPending} onChange={e=>set(item.id,{accept:e.target.checked})}/>Je confirme l’exactitude des informations de cette déclaration.</label>
            </section>;
          })}
          <Button type="submit" className="min-h-11" disabled={sign.isPending||result.declaration.cases.some(item=>!values[item.id]?.strokes.length)}>{sign.isPending?'Enregistrement…':'Signer et transmettre au centre'}</Button>
          <p className="text-sm text-slate-600">Les déclarations signées sont déposées dans votre dossier au centre, sans envoi direct à l’assurance.</p>
        </>}
        {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
      </form>}
    </div>
  </main>;
}

export function ClaimDeclarationStaffPanel({leadId}:{leadId:string}){
  const {profile}=useAuth();
  return profile?.role==='admin'?<AdminPanel leadId={leadId}/>:null;
}
function AdminPanel({leadId}:{leadId:string}){
  const [text,setText]=useState('');
  const [plate,setPlate]=useState('');
  const [url,setUrl]=useState('');
  const [message,setMessage]=useState('');
  const queryClient=useQueryClient();
  const key=['claim-declaration-packets',leadId];
  const packets=useQuery({ queryKey:key,queryFn:()=>invoke<{packets:Packet[]}>({action:'list',lead_id:leadId}),retry:false });
  const refresh=()=>queryClient.invalidateQueries({queryKey:['claim-declaration-packets']});
  const create=useMutation({
    mutationFn:()=>invoke<{token:string;expires_at:string}>({action:'create',lead_id:leadId,circumstance:text,second_registration:plate.trim()}),
    onSuccess:async r=>{setUrl(location.origin+'/declaration#'+r.token);setMessage('Lien créé. Copiez-le pour le remettre au client.');await refresh();},
    onError:e=>setMessage(e.message)
  });
  const revoke=useMutation({mutationFn:(packet_id:string)=>invoke({action:'revoke',lead_id:leadId,packet_id}),onSuccess:async()=>{setUrl('');setMessage('Lien révoqué.');await refresh();},onError:e=>setMessage(e.message)});
  return <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h3 className="font-semibold">Déclaration circonstanciée</h3>
      <p className="text-sm text-muted-foreground">Le lien privé expire après 7 jours. Aucun SMS ni e-mail n’est envoyé automatiquement.</p>
      {packets.isError ? <p role="status" className="text-sm">Le service de déclaration n’est pas disponible.</p> : <form className="grid gap-2" onSubmit={e=>{e.preventDefault();setMessage('');create.mutate();}}>
        <label className="text-sm">Circonstances<textarea className="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2" value={text} onChange={e=>setText(e.target.value)} maxLength={280} required/></label>
        <label className="text-sm">Deuxième véhicule du même client (facultatif)<input placeholder="AB-123-CD" className="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2" value={plate} onChange={e=>setPlate(e.target.value)} maxLength={12}/></label>
        <Button type="submit" disabled={create.isPending||packets.isPending||!text.trim()}>Générer le lien de signature</Button>
      </form>}
      {url&&<div className="flex flex-wrap gap-2">
        <input aria-label="Lien privé de signature" value={url} readOnly className="w-full rounded-md border border-border bg-background px-3 py-2"/>
        <Button variant="outline" onClick={()=>navigator.clipboard.writeText(url).then(()=>setMessage('Lien copié.')).catch(()=>setMessage('Sélectionnez le lien pour le copier manuellement.'))}>Copier le lien</Button>
      </div>}
      {message&&<p role="status" className="text-sm">{message}</p>}
      {(packets.data?.packets??[]).map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <p className="text-sm">{p.cases.map(c=>c.registration).join(' / ')} · {p.signed_at?'Signée':p.revoked_at?'Révoquée':new Date(p.expires_at)<=new Date()?'Expirée':'En attente de signature'}</p>
        {p.signed_at?<Button variant="outline" size="sm" onClick={()=>download({action:'staff_pdf',lead_id:leadId,packet_id:p.id}).catch(e=>setMessage(e.message))}>PDF signé de ce dossier</Button>:!p.revoked_at&&new Date(p.expires_at)>new Date()&&<Button variant="outline" size="sm" disabled={revoke.isPending} onClick={()=>{if(window.confirm('Révoquer ce lien de signature ?'))revoke.mutate(p.id);}}>Révoquer</Button>}
      </div>)}
    </section>;
}
