import { useEffect, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { CircleMarker, MapContainer, TileLayer, Tooltip } from 'react-leaflet';
import { Camera, ImagePlus, Navigation, MapPin, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/features/auth/auth-context';
import { useQuery } from '@tanstack/react-query';
import { listPilotPhotos, photoKey, uploadPilotPhoto } from './photos-intervention-service';
import { PhotoSeriesButton } from './photo-series';
import { uploadPhotoBatch, type PhotoBatchResult } from './photo-series-model';
import 'leaflet/dist/leaflet.css';

const TILE = 'https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png';
type Appt = {id:string; lead_id:string|null; assigned_user_id:string|null; start_time:string; end_time:string; status:string; at_workshop:boolean; vehicle_registration:string|null; vehicle_make:string|null; vehicle_model:string|null};
type State = {appointment_id:string; phase:'en_route'|'arrive'|'termine'; eta_minutes:number|null; updated_at:string};
type Point = {appointment_id:string; latitude:number; longitude:number; expires_at:string; seen_at:string};
type Window = {appointment_id:string; opens_at:string; closes_at:string};
const time = (d: string) => new Date(d).toLocaleTimeString('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'});
const date = (d: Date) => new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const today = () => date(new Date());
const vehicle = (a:Appt) => [a.vehicle_make,a.vehicle_model].filter(Boolean).join(' ') || 'Véhicule non renseigné';

function Controls({id,leadId,actorId,workspaceId,phase,onChange}: {
 id:string;leadId:string|null;actorId:string;workspaceId:string;phase?:State['phase'];onChange:()=>void
}){
 const photos=useQuery({queryKey:photoKey(id),queryFn:()=>listPilotPhotos([id]),enabled:!!leadId});
 const avant=photos.data?.filter(photo=>photo.kind==='avant').length ?? 0;
 const apres=photos.data?.filter(photo=>photo.kind==='apres').length ?? 0;
 const [msg,setMsg]=useState('');
 const [sending,setSending]=useState(false);
 const [gps,setGps]=useState(false);
 const uploadLock=useRef(false);
 const cameraInput=useRef<HTMLInputElement>(null);
 const galleryInput=useRef<HTMLInputElement>(null);
 const nativeKind=useRef<'avant'|'apres'>('avant');
 const active=useRef<{token:string; inserted:boolean; stopped:boolean; busy:boolean; interval?:number}|null>(null);
 async function remove(token:string) {
   await supabase.from('crm_trip_position').delete().eq('appointment_id',id).eq('share_id',token);
 }
 function stop(show:boolean){
   const s=active.current;
   if(s){s.stopped=true;active.current=null;window.clearInterval(s.interval);void remove(s.token);}
   if(show){setGps(false);setMsg('Partage arrêté sur ce téléphone. Le dernier point expire au plus tard dans 45 secondes.');}
 }
 useEffect(()=>{
   function hide(){if(document.visibilityState!=='visible'&&active.current)stop(true);}
   function leave(){stop(false);}
   document.addEventListener('visibilitychange',hide);
   window.addEventListener('pagehide',leave);
   return ()=>{document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',leave);stop(false);};
 // cleanup always uses the appointment associated with this mounted control
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[id]);
 async function setPhase(next:State['phase'],previous=phase) {
   const row={phase:next,eta_minutes:null};
   const query=previous
     ? supabase.from('crm_trip_state').update(row).eq('appointment_id',id).eq('phase',previous)
     : supabase.from('crm_trip_state').insert({...row,appointment_id:id});
   const {error,data}=await query.select('phase').maybeSingle();
   onChange();
   if(error||data?.phase!==next)throw Error('Étape non enregistrée. Réessaie ou vérifie le créneau du pilote.');
 }
 async function depart(){
   setSending(true);
   try {
    await setPhase('en_route');
    start();
   } catch (e) {setMsg((e as Error).message);}
   finally {setSending(false);}
 }
 function start(){
   if(active.current)return;
   if(!window.isSecureContext||!navigator.geolocation||document.visibilityState!=='visible'){
    setMsg('En route enregistré, sans position GPS.');return;
   }
   const s={token:crypto.randomUUID(),inserted:false,stopped:false,busy:false,interval:undefined as number|undefined};
   active.current=s;setMsg('Demande de position…');
   function fail(hint:string){if(active.current!==s)return;stop(false);setGps(false);setMsg(hint);}
   function ping(){
    if(s.stopped||s.busy||document.visibilityState!=='visible')return;
    s.busy=true;
    navigator.geolocation.getCurrentPosition(async (p)=>{
     if(s.stopped||document.visibilityState!=='visible'){s.busy=false;return;}
     if(!Number.isFinite(p.coords.accuracy)||p.coords.accuracy>500){
       s.busy=false;fail('En route enregistré. Position GPS trop imprécise.');return;
     }
     const row={latitude:Number(p.coords.latitude.toFixed(4)),longitude:Number(p.coords.longitude.toFixed(4))};
     const q=s.inserted
       ? await supabase.from('crm_trip_position').update(row).eq('appointment_id',id).eq('share_id',s.token).select('share_id').maybeSingle()
       : await supabase.from('crm_trip_position').insert({...row,appointment_id:id,share_id:s.token}).select('share_id').maybeSingle();
     s.busy=false;
     if(s.stopped){void remove(s.token);return;}
     if(q.error||!q.data){fail('En route enregistré. Position GPS non confirmée.');return;}
     s.inserted=true;setGps(true);setMsg('Position partagée pendant ce trajet. Garde le CRM au premier plan.');
    },()=>{s.busy=false;fail('En route enregistré. Position GPS non partagée.');},
    {enableHighAccuracy:false,timeout:9000,maximumAge:0});
   }
   ping(); s.interval=window.setInterval(ping,14000);
 }
 async function ajouter(files:File[],kind:'avant'|'apres',onProgress?: (done:number,total:number)=>void):Promise<PhotoBatchResult>{
  if(!leadId || sending || uploadLock.current)return {saved:0,failed:files,errors:['Rendez-vous indisponible pour cet envoi.']};
  uploadLock.current=true;
  stop(false);setGps(false);setSending(true);setMsg('');
  try {
   const result=await uploadPhotoBatch(files,file=>uploadPilotPhoto({workspaceId,appointmentId:id,actorId,kind,file}),onProgress);
   await photos.refetch().catch(()=>undefined);
   if(result.saved>0&&kind==='avant'&&phase==='en_route'){
    try {await setPhase('arrive');} catch {
     setMsg(`${result.saved} photo(s) ajoutée(s). L’étape est à confirmer avec « Terminé ».`);return result;
    }
   }
   setMsg(result.failed.length?`${result.saved}/${files.length} photo(s) ajoutée(s). ${result.failed.length} envoi(s) non confirmé(s).`:`${result.saved} photo(s) ajoutée(s) à la fiche client.`);
   return result;
  }finally{uploadLock.current=false;setSending(false);}
 }

 async function terminer(){
  setSending(true);stop(false);setGps(false);
  try{
   if(phase==='en_route')await setPhase('arrive','en_route');
   await setPhase('termine','arrive');
   setMsg('Pose terminée. Prends maintenant les photos après.');
  }catch(e){setMsg((e as Error).message);}
  finally{setSending(false);}
 }
 const kind:'avant'|'apres'=phase==='termine'?'apres':'avant';
 const action='min-h-12 w-full rounded-xl bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-60';
 return <div className="mt-4 space-y-3">
  {!leadId ? <p className="text-sm">Ce rendez-vous n’est pas relié à une fiche client. Aucune photo ne peut être envoyée.</p>
   :!phase ? <>
    <button type="button" className={action} disabled={sending} onClick={()=>void depart()}>En route</button>
    <p className="text-xs text-muted-foreground">À l’arrêt uniquement. En route essaie aussi de partager ta position pendant le trajet. Tu peux refuser la localisation ou l’arrêter sans changer le statut. Le CRM doit rester au premier plan.</p>
   </>:<>
    <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden disabled={sending} aria-label={`Appareil photo ${kind==='avant'?'avant':'après'}`}
      onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void ajouter([file],nativeKind.current);}} />
    <input ref={galleryInput} type="file" accept="image/*" multiple hidden disabled={sending} aria-label={`Galerie ${kind==='avant'?'avant':'après'}`}
      onChange={event=>{const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';if(files.length)void ajouter(files,nativeKind.current);}} />
    <button type="button" className={phase==='termine'||!avant?action:'min-h-12 w-full rounded-xl border px-4 py-2'} disabled={sending}
      onClick={()=>{nativeKind.current=kind;cameraInput.current?.click();}}><Camera className="mr-2 inline size-5"/>{(kind==='avant'?avant:apres)?'Ajouter une photo':'Prendre une photo'} {kind==='avant'?'avant':'après'}</button>
    <PhotoSeriesButton kind={kind} className="min-h-12 w-full rounded-xl" variant="outline" disabled={sending}
     onIndex={ajouter}><Camera className="mr-2 inline size-5"/>Photos {kind==='avant'?'avant':'après'} en série</PhotoSeriesButton>
    <button type="button" className="min-h-12 w-full rounded-xl border px-4 py-2" disabled={sending}
      onClick={()=>{nativeKind.current=kind;galleryInput.current?.click();}}><ImagePlus className="mr-2 inline size-5"/>Importer {kind==='avant'?'avant':'après'}</button>
    {(avant>0||apres>0)&&<p className="text-sm text-muted-foreground">{avant} avant · {apres} après dans la fiche</p>}
    {phase!=='termine'&&avant>0&&<button type="button" className={action} disabled={sending} onClick={()=>void terminer()}>Terminé</button>}
    {phase==='en_route'&&!avant&&<button type="button" className="min-h-11 text-sm underline" disabled={sending} onClick={()=>active.current?stop(true):start()}>{gps||active.current?'Arrêter le partage':'Reprendre le partage GPS'}</button>}
   </>}
  {photos.isError&&<button type="button" className="text-sm underline" onClick={()=>void photos.refetch()}>Recharger les photos de la fiche</button>}
  {sending&&<p role="status" className="text-sm">Enregistrement…</p>}
  {msg&&<p role="status" className="text-sm">{msg}</p>}
 </div>;
}

export function TechniciensPilotPage(){
 const {actorProfile,impersonation}=useAuth();
 const [params]=useSearchParams();
 const selected=params.get('rdv');
 const [jobs,setJobs]=useState<Appt[]>([]);
 const [marks,setMarks]=useState<Point[]>([]);
 const [states,setStates]=useState<State[]>([]);
 const [pilots,setPilots]=useState<Window[]>([]);
 const [names,setNames]=useState<Record<string,string>>({});
 const [fault,setFault]=useState('');
 const [tick,setTick]=useState(Date.now());
 const [refresh,setRefresh]=useState(0);
 const role=actorProfile?.role;
 const worker=role==='technician'||(role==='admin'&&params.get('essai')==='1');
 const allow=!impersonation&&actorProfile?.dans_zone_test===true&&['admin','manager','technician'].includes(role??'');
 useEffect(()=>{
  if(!allow||!actorProfile)return;
  let cancelled=false,busy=false;
  async function load(){
   if(busy)return;busy=true;
   try {
    let q=supabase.from('appointments').select('id,lead_id,assigned_user_id,start_time,end_time,status,at_workshop,vehicle_registration,vehicle_make,vehicle_model').eq('type','intervention').eq('workspace_id',actorProfile!.workspace_id).gte('start_time',new Date(Date.now()-129600000).toISOString()).lt('start_time',new Date(Date.now()+129600000).toISOString()).order('start_time').limit(300);
    if(worker)q=q.eq('assigned_user_id',actorProfile!.id);
    const a=await q;if(a.error)throw a.error;
    const items=(a.data??[] as Appt[]).filter(x=>date(new Date(x.start_time))===today()&&!['cancelled','no_show'].includes(x.status));
    const ids=items.map(x=>x.id);
    const people=[...new Set(items.map(x=>x.assigned_user_id).filter((x):x is string=>!!x))];
    const empty=Promise.resolve({data:[],error:null});
    const [p,s,g,n]=await Promise.all([
      ids.length?supabase.from('crm_trip_pilots').select('appointment_id,opens_at,closes_at').in('appointment_id',ids):empty,
      ids.length?supabase.from('crm_trip_state').select('appointment_id,phase,eta_minutes,updated_at').in('appointment_id',ids):empty,
      !worker&&ids.length?supabase.from('crm_trip_position').select('appointment_id,latitude,longitude,expires_at,seen_at').in('appointment_id',ids):empty,
      !worker&&people.length?supabase.from('profiles').select('id,first_name,last_name').in('id',people):empty,
    ]);
    if(cancelled)return;
    if(p.error||s.error||g.error)throw Error('Pilote indisponible');
    setJobs(items);setMarks(g.data as Point[]);setStates(s.data as State[]);setPilots(p.data as Window[]);
    setNames(Object.fromEntries((n.data??[]).map(x=>[x.id,[x.first_name,x.last_name].filter(Boolean).join(' ')])));
    setFault('');
   } catch {if(!cancelled){setFault('Les données du pilote ne sont pas disponibles.');setMarks([]);}}
   finally{busy=false;}
  }
  void load();const timer=window.setInterval(()=>void load(),12000);
  const clock=window.setInterval(()=>setTick(Date.now()),1000);
  return ()=>{cancelled=true;window.clearInterval(timer);window.clearInterval(clock);};
 },[allow,actorProfile,worker,refresh]);
 if(!allow)return <p className="p-6">Cette vue est réservée aux techniciens et responsables, sans délégation.</p>;
 const visible=marks.filter(p=>Date.parse(p.expires_at)>tick);
 const eligible=worker?jobs.filter(x=>!x.at_workshop&&pilots.some(p=>p.appointment_id===x.id)):jobs;
 const shown=worker&&selected?eligible.filter(x=>x.id===selected):eligible;
 return <main className="min-h-0 flex-1 overflow-y-auto p-4 md:p-8">
  <Link to="/calendar" className="mb-3 inline-block text-sm underline">Retour au planning</Link>
  <h1 className="text-3xl font-semibold">{worker?'Mes interventions':'Techniciens'}</h1>
  <p className="my-2 text-sm text-muted-foreground">Pilote CRM. Rendez-vous du planning existant, sans écriture dans Onify.</p>
  {fault&&<p role="alert" className="my-4 rounded border p-3">{fault}</p>}
  {!fault&&!shown.length&&<p className="my-4 text-sm">Aucune intervention à afficher pour cette vue.</p>}
  <div className={worker?'max-w-xl space-y-3':'grid gap-4 lg:grid-cols-2'}>
   <div className="space-y-3">{shown.map(job=>{
     const status=states.find(x=>x.appointment_id===job.id);
     const pilot=pilots.find(x=>x.appointment_id===job.id);
     const opened=!!pilot&&tick>=Date.parse(pilot.opens_at)&&tick<Date.parse(pilot.closes_at);
     const share=visible.find(x=>x.appointment_id===job.id);
     const onRoad=status?.phase==='en_route'&&!!pilot&&tick<Date.parse(pilot.closes_at);
     return <article key={job.id} className="rounded-xl border bg-card p-4">
      {!worker&&<p className="text-sm text-muted-foreground">{names[job.assigned_user_id??'']||'Technicien non renseigné'} · {job.at_workshop?'Atelier':'Déplacement'}</p>}
      <div className="flex flex-wrap items-center gap-2"><strong>{vehicle(job)}</strong>{job.vehicle_registration&&<span className="rounded border px-2 text-xs">{job.vehicle_registration}</span>}</div>
      <p className="text-sm">{time(job.start_time)}–{time(job.end_time)} · {job.status==='completed'||status?.phase==='termine'?'Terminé':status?.phase==='arrive'?'En intervention':onRoad?'En route':status?.phase==='en_route'?'Trajet à confirmer':job.at_workshop?'Prévu en atelier':'Planifié'}</p>
      {onRoad&&<p className="mt-2 text-sm"><Navigation className="mr-1 inline size-4"/>{!worker&&(share?'Position partagée':'Sans position récente')}{status.eta_minutes!==null&&' · '+status.eta_minutes+' min à '+time(status.updated_at)+' (saisi par le technicien)'}</p>}
      {!worker&&pilot&&job.lead_id&&<Link className="mt-2 inline-block text-sm underline" to={'/interventions/'+job.lead_id+'?tab=documents'}>Voir les photos dans la fiche</Link>}
      {worker&&opened&&!job.at_workshop&&['scheduled','confirmed'].includes(job.status)?<Controls key={job.id} id={job.id} leadId={job.lead_id} actorId={actorProfile!.id} workspaceId={actorProfile!.workspace_id} phase={status?.phase} onChange={()=>setRefresh(x=>x+1)}/>:worker&&<p className="mt-2 text-xs text-muted-foreground">Partage non ouvert pour ce rendez-vous.</p>}
     </article>;
   })}</div>
   {!worker&&<section className="overflow-hidden rounded-xl border">
    <h2 className="p-4 font-semibold"><MapPin className="mr-1 inline size-4"/>Positions partagées</h2>
    <MapContainer center={[50.635,3.126]} zoom={10} className="h-[400px]" scrollWheelZoom={false}>
      <TileLayer url={TILE} attribution="© IGN / Géoplateforme"/>
      {visible.map(p=><CircleMarker key={p.appointment_id} center={[p.latitude,p.longitude]} radius={9} pathOptions={{color:'#174ab9',fillOpacity:0.9}}><Tooltip>{names[jobs.find(a=>a.id===p.appointment_id)?.assigned_user_id??'']||'Technicien'} · {time(p.seen_at)}</Tooltip></CircleMarker>)}
    </MapContainer>
    <p className="p-3 text-xs text-muted-foreground"><ShieldCheck className="mr-1 inline size-4"/>{visible.length?'Dernier point récent uniquement, aucun historique de trajet.':'Aucune position de trajet partagée actuellement.'}</p>
   </section>}
  </div>
 </main>;
}
