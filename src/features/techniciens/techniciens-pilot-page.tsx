import { useEffect, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { CircleMarker, MapContainer, TileLayer, Tooltip } from 'react-leaflet';
import { Navigation, MapPin, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/features/auth/auth-context';
import 'leaflet/dist/leaflet.css';

const TILE = 'https://data.geopf.fr/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png';
type Appt = {id:string; assigned_user_id:string|null; start_time:string; end_time:string; status:string; at_workshop:boolean; vehicle_registration:string|null; vehicle_make:string|null; vehicle_model:string|null};
type State = {appointment_id:string; phase:'en_route'|'arrive'; eta_minutes:number|null; updated_at:string};
type Point = {appointment_id:string; latitude:number; longitude:number; expires_at:string; seen_at:string};
type Window = {appointment_id:string; opens_at:string; closes_at:string};
const time = (d: string) => new Date(d).toLocaleTimeString('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'});
const date = (d: Date) => new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const today = () => date(new Date());
const vehicle = (a:Appt) => [a.vehicle_make,a.vehicle_model].filter(Boolean).join(' ') || 'Véhicule non renseigné';

function Controls({id,phase,onChange}: {id:string;phase?:State['phase'];onChange:()=>void}){
 const [msg,setMsg]=useState('');
 const [sending,setSending]=useState(false);
 const [gps,setGps]=useState(false);
 const [eta,setEta]=useState('');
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
 async function setPhase(next:State['phase']){
   if(next==='arrive'&&active.current)stop(true);
   setSending(true);
   const v=Number(eta);
   const row={phase:next,eta_minutes:next==='en_route'&&Number.isInteger(v)&&v>=1&&v<=180?v:null};
   const query=phase
     ? supabase.from('crm_trip_state').update(row).eq('appointment_id',id)
     : supabase.from('crm_trip_state').insert({...row,appointment_id:id});
   const {error,data}=await query.select('phase').maybeSingle();
   setSending(false);
   if(error||data?.phase!==next){setMsg('Statut non enregistré. Vérifie que le créneau du pilote est ouvert.');return;}
   setMsg(next==='arrive'?'Arrivée signalée. La position n’est plus visible.':'Statut En route enregistré.');
   onChange();
 }
 function start(){
   if(active.current||phase!=='en_route')return;
   if(!window.isSecureContext||!navigator.geolocation||document.visibilityState!=='visible'){
    setMsg('Position indisponible sur cet écran. Le statut et l’ETA manuelle restent possibles.');return;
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
       s.busy=false;fail('Position trop imprécise. Le statut et l’ETA manuelle restent possibles.');return;
     }
     const row={latitude:Number(p.coords.latitude.toFixed(4)),longitude:Number(p.coords.longitude.toFixed(4))};
     const q=s.inserted
       ? await supabase.from('crm_trip_position').update(row).eq('appointment_id',id).eq('share_id',s.token).select('share_id').maybeSingle()
       : await supabase.from('crm_trip_position').insert({...row,appointment_id:id,share_id:s.token}).select('share_id').maybeSingle();
     s.busy=false;
     if(s.stopped){void remove(s.token);return;}
     if(q.error||!q.data){fail('Partage non confirmé. Essaie à l’arrêt ou garde l’ETA manuelle.');return;}
     s.inserted=true;setGps(true);setMsg('Position partagée pendant ce trajet. Garde le CRM au premier plan.');
    },()=>{s.busy=false;fail('Accès à la position refusé ou indisponible. Tu peux indiquer l’ETA manuellement.');},
    {enableHighAccuracy:false,timeout:9000,maximumAge:0});
   }
   ping(); s.interval=window.setInterval(ping,14000);
 }
 if(phase==='arrive')return <p className="text-sm text-muted-foreground">Arrivée signalée. Aucun partage actif.</p>;
 return <div className="mt-3 space-y-3">
  <div className="flex flex-wrap items-center gap-2">
   <label className="text-sm">Arrivée estimée (min) <input aria-label="Arrivée estimée en minutes" type="number" min={1} max={180} value={eta} onChange={e=>setEta(e.target.value)} className="ml-1 w-20 rounded border bg-background p-2"/></label>
   <button type="button" className="rounded border px-3 py-2 text-sm" disabled={sending} onClick={()=>void setPhase('en_route')}>{phase==='en_route'?'Actualiser l’ETA':'En route sans GPS'}</button>
  </div>
  {phase==='en_route'&&<div className="flex flex-wrap gap-2">
   <button type="button" className="rounded bg-primary px-3 py-2 text-sm text-primary-foreground" onClick={()=>active.current?stop(true):start()}>{gps||active.current?'Arrêter le partage':'Partager ma position'}</button>
   <button type="button" className="rounded border px-3 py-2 text-sm" disabled={sending} onClick={()=>void setPhase('arrive')}>Je suis arrivé</button>
  </div>}
  {msg&&<p role="status" className="text-sm">{msg}</p>}
  <p className="text-xs text-muted-foreground">À utiliser à l’arrêt. Position visible par les responsables habilités. Le GPS s’arrête si tu quittes cet écran et n’est pas garanti téléphone verrouillé.</p>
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
 const worker=role==='technician'||(role==='admin'&&!!selected&&params.get('essai')==='1');
 const allow=!impersonation&&actorProfile?.dans_zone_test===true&&['admin','manager','technician'].includes(role??'');
 useEffect(()=>{
  if(!allow||!actorProfile)return;
  let cancelled=false,busy=false;
  async function load(){
   if(busy)return;busy=true;
   try {
    let q=supabase.from('appointments').select('id,assigned_user_id,start_time,end_time,status,at_workshop,vehicle_registration,vehicle_make,vehicle_model').eq('type','intervention').eq('workspace_id',actorProfile!.workspace_id).gte('start_time',new Date(Date.now()-129600000).toISOString()).lt('start_time',new Date(Date.now()+129600000).toISOString()).order('start_time').limit(300);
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
 const shown=worker&&selected?jobs.filter(x=>x.id===selected):jobs;
 return <main className="min-h-0 flex-1 overflow-y-auto p-4 md:p-8">
  <Link to="/calendar" className="mb-3 inline-block text-sm underline">Retour au planning</Link>
  <h1 className="text-3xl font-semibold">{worker?'Mon trajet professionnel':'Techniciens'}</h1>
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
      <p className="text-sm">{time(job.start_time)}–{time(job.end_time)} · {job.status==='completed'?'Terminé':status?.phase==='arrive'?'Arrivé':onRoad?'En route':status?.phase==='en_route'?'Trajet à confirmer':job.at_workshop?'Prévu en atelier':'Planifié'}</p>
      {onRoad&&<p className="mt-2 text-sm"><Navigation className="mr-1 inline size-4"/>{!worker&&(share?'Position partagée':'Sans position récente')}{status.eta_minutes!==null&&' · '+status.eta_minutes+' min à '+time(status.updated_at)+' (saisi par le technicien)'}</p>}
      {worker&&opened&&!job.at_workshop&&['scheduled','confirmed'].includes(job.status)?<Controls key={job.id} id={job.id} phase={status?.phase} onChange={()=>setRefresh(x=>x+1)}/>:worker&&<p className="mt-2 text-xs text-muted-foreground">Partage non ouvert pour ce rendez-vous.</p>}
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
