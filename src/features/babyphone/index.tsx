
import {useEffect,useRef,useState} from "react";
import {Moon, Baby, Smartphone, Video, VideoOff, Mic, ShieldCheck, Wifi, Check, ArrowLeft, Volume2, VolumeX, AlertTriangle, Link2, Maximize, Heart, Radio, Sun, Monitor} from "lucide-react";
import {maintainScreen,type AwakeState} from "./awake";
import {gatherLocalDescription,hasIceCandidates,IceCandidateError} from "./ice";
import {supabase} from "@/lib/supabase";
import "./dodo.css";
type Role="baby"|"parent";
const hex=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
interface Signal {
  ok?:boolean; status?:number;error?:string; room:string; epoch:number;
  peerOnline:boolean;restart:boolean;offer?:RTCSessionDescriptionInit;answer?:RTCSessionDescriptionInit;
}
async function request(payload:Record<string,unknown>):Promise<Signal>{
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),6500);
 try{
  const {data,error,status}=await supabase.rpc("rpb_babyphone_signal",{payload}).abortSignal(controller.signal);
  if(error){
    if(status===401||status===403)throw Object.assign(new Error("Session CRM expirée ou accès refusé."),{status:403});
    throw new Error("Le CRM est temporairement inaccessible.");
  }
  const result=data as Signal;
  if(result.error)throw Object.assign(new Error(result.error),{status:result.status});
  return result;
 }finally{clearTimeout(timeout)}
}
export default function Page(){
 const [role,setRole]=useState<Role|null>(null),[camera,setCamera]=useState(true),[front,setFront]=useState(false),[busy,setBusy]=useState(false),[phase,setPhase]=useState("idle"),[error,setError]=useState(""),[muted,setMuted]=useState(false),[level,setLevel]=useState(0),[online,setOnline]=useState(false),[screen,setScreen]=useState(false),[remoteVideo,setRemoteVideo]=useState(false),[elapsed,setElapsed]=useState(0),[dim,setDim]=useState(false),[wake,setWake]=useState<AwakeState>("pending");
 const [night,setNight]=useState(false),[gain,setGain]=useState(240),[contrast,setContrast]=useState(112);
 const running=busy || phase!=="idle";
 const awake=useRef<ReturnType<typeof maintainScreen>|null>(null);
 useEffect(()=>{
   if(!running)return;
   const controller=maintainScreen(setWake);
   awake.current=controller;
   return ()=>{controller.stop();awake.current=null};
 },[running]);
 const video=useRef<HTMLVideoElement>(null),pc=useRef<RTCPeerConnection|null>(null),local=useRef<MediaStream|null>(null),remote=useRef<MediaStream|null>(null),ticket=useRef({room:"",key:"",role:"baby" as Role}),timer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined),meter=useRef<ReturnType<typeof setTimeout> | undefined>(undefined),ctx=useRef<AudioContext|null>(null),alive=useRef(0),answered=useRef(false),connected=useRef(false);
 const epoch=useRef(1),since=useRef(0),retry=useRef(false),stopPoll=useRef<()=>void>(()=>{});
 const [soundBlocked,setSoundBlocked]=useState(false);
 const [previewIssue,setPreviewIssue]=useState("");
 const videoRecovery=useRef(false);
 const [ended,setEnded]=useState(false);
 useEffect(()=>()=>cleanup(true),[]);
 useEffect(()=>{if(phase!=="connected")return;const t=setInterval(()=>setElapsed(n=>n+1),1000);return()=>clearInterval(t)},[phase]);
 // Do not repeatedly detach and reattach the same stream on a status change:
 // Safari may stop presenting video when srcObject is reset unnecessarily.
 function playPreview(s:MediaStream|null,baby:boolean){
  const v=video.current;if(!v||!s)return;
  if(v.srcObject!==s)v.srcObject=s;
  v.playsInline=true;
  if(baby)v.muted=true;
  const same=()=>video.current===v&&v.srcObject===s;
  const liveVideo=()=>s.getVideoTracks().some(track=>track.readyState==="live"&&!track.muted);
  void v.play().then(()=>{
   if(same()&&liveVideo()&&v.videoWidth>0)setPreviewIssue("");
  }).catch(()=>{
   if(same()){if(liveVideo())setPreviewIssue("Lecture vidéo suspendue. Appuie sur Réactiver l’image.");if(!baby)setSoundBlocked(true)}
  });
 }
 useEffect(()=>{if(!videoRecovery.current)playPreview(role==="baby"?local.current:remote.current,role==="baby")},[role,phase,screen,remoteVideo]);
 async function restartVideo(){
  // Activated only by the person beside the baby phone. Keep its microphone
  // and existing private signalling session intact; the video may pause briefly.
  const previous=local.current,g=alive.current;
  if(role!=="baby"||!camera||busy||videoRecovery.current||!previous)return;
  videoRecovery.current=true;setBusy(true);setOnline(false);setPhase("lost");
  setPreviewIssue("Reprise de la caméra en cours…");
  setError("Image momentanément interrompue. Vérifie la chambre.");
  const oldTracks=previous.getVideoTracks();
  oldTracks.forEach(t=>t.stop()); // release the physical camera before asking iOS again
  try{
   const fresh=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:front?"user":"environment"}}});
   if(g!==alive.current){fresh.getTracks().forEach(t=>t.stop());return}
   const track=fresh.getVideoTracks()[0];
   if(!track){fresh.getTracks().forEach(t=>t.stop());throw new Error("Aucune image disponible.")}
   const next=new MediaStream([...previous.getAudioTracks(),track]);local.current=next;
   const sender=pc.current?.getSenders().find(s=>s.track&&oldTracks.some(t=>t===s.track));
   if(sender){try{await sender.replaceTrack(track)}catch{if(g===alive.current)retry.current=true}}
   else retry.current=true;
   if(g!==alive.current)return;
   setPreviewIssue("Vérifie que l’image est bien visible sur les deux appareils.");
   playPreview(next,true);
  }catch(reason){
   if(g===alive.current){const e=reason as Error;setPreviewIssue(e.name==="NotAllowedError"?"Autorise la caméra dans le navigateur, puis réessaie.":"Caméra indisponible. Ferme les autres applications utilisant la caméra puis réessaie.");setError("Image indisponible. Vérifie la chambre.")}
  }finally{videoRecovery.current=false;if(g===alive.current)setBusy(false)}
 }
 function cleanup(send=true){alive.current++;videoRecovery.current=false;setPreviewIssue("");setEnded(false);stopPoll.current();retry.current=false;epoch.current=1;since.current=0;setSoundBlocked(false);clearTimeout(timer.current);clearInterval(meter.current);pc.current?.close();pc.current=null;local.current?.getTracks().forEach(t=>t.stop());local.current=null;remote.current=null;ctx.current?.close().catch(()=>{});ctx.current=null;setWake("pending");if(send&&ticket.current.room)request({action:"end",...ticket.current}).catch(()=>{});ticket.current={room:"",key:"",role:"baby"};answered.current=false;connected.current=false;}
 function reset(){cleanup();setNight(false);setGain(240);setContrast(112);setPhase("idle");setRole(null);setBusy(false);setError("");setLevel(0);setOnline(false);setElapsed(0);setDim(false);setMuted(false);setScreen(false);setRemoteVideo(false)}
 function meterStream(s:MediaStream){try{if(!s.getAudioTracks().length)return;const ac=new AudioContext();ctx.current=ac;const node=ac.createMediaStreamSource(s),a=ac.createAnalyser();a.fftSize=1024;node.connect(a);const data=new Uint8Array(a.fftSize);ac.resume().catch(()=>{});clearInterval(meter.current);meter.current=setInterval(()=>{a.getByteTimeDomainData(data);let sum=0;for(const x of data)sum+=(x-128)**2;setLevel(Math.min(100,Math.sqrt(sum/data.length)*8))},120)}catch{/* Option facultative indisponible sur ce navigateur. */}}
 function makePeer(generation:number){
  const old=pc.current;
  const p=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:"stun:stun1.l.google.com:19302"}]});
  pc.current=p;old?.close();answered.current=false;since.current=Date.now();
  const valid=()=>generation===alive.current&&pc.current===p;
  p.onconnectionstatechange=()=>{
   if(!valid())return;
   if(p.connectionState==="connected"){connected.current=true;since.current=0}
   if(["disconnected","failed","closed"].includes(p.connectionState)){if(p.connectionState==="failed")retry.current=true;if(!since.current)since.current=Date.now();setOnline(false);setPhase("lost");setError("Flux interrompu. Vérifie la chambre pendant la reconnexion.");navigator.vibrate?.([200,100,200])}
  };
  if(!local.current){
   const stream=new MediaStream();remote.current=stream;setRemoteVideo(false);
   p.ontrack=e=>{
    if(!valid())return;
    stream.addTrack(e.track);setRemoteVideo(stream.getVideoTracks().length>0);
    if(valid())playPreview(stream,false);
    if(e.track.kind==="audio"){ctx.current?.close().catch(()=>{});meterStream(stream)}
   }
  }
  return p;
 }
 async function offerFor(g:number){
   const s=local.current!;
   const p=makePeer(g);
   for(const t of s.getTracks()){
     const sender=p.addTrack(t,s);
     if(t.kind==="video"){
       const params=sender.getParameters();
       if(params.encodings?.length){params.encodings[0].maxBitrate=520000;await sender.setParameters(params).catch(()=>{})}
     }
   }
   const sdp=await gatherLocalDescription(p,await p.createOffer());
   since.current=Date.now();
   return sdp;
 }
 async function accept(g:number,offer:RTCSessionDescriptionInit,version:number){
   if(!hasIceCandidates(offer.sdp))throw new IceCandidateError("Le téléphone bébé n’a transmis aucune adresse réseau. Reconnexion en cours.");
   const p=makePeer(g);
   await p.setRemoteDescription(offer);
   const sdp=await gatherLocalDescription(p,await p.createAnswer());
   if(g!==alive.current)return;
   const result=await request({action:"answer",...ticket.current,epoch:version,sdp});
   if(g===alive.current){
    if(result.ok){epoch.current=version;since.current=Date.now()}
    else{retry.current=true;throw new IceCandidateError("La connexion a changé pendant la tentative. Reconnexion en cours.")}
   }
 }
 function poll(g:number){
  let lastOK=Date.now(),lastMedia=Date.now(),frames=-1,packets=-1,lastPackets=Date.now(),wasOffline=false;
  const baby=ticket.current.role==="baby";
  const current=()=>g===alive.current;
  const warn=(message:string)=>{setOnline(false);setPhase("lost");setError(message)};
  const loop=async()=>{
   if(!current())return;
   try{
    const tracks=(baby?local:remote).current?.getTracks()||[];
    const mediaOk=tracks.length>0&&tracks.every(t=>t.readyState==="live"&&!t.muted);
    const j=await request({action:"poll",...ticket.current,epoch:epoch.current,mediaOk,reconnect:!baby&&retry.current});
    if(!current())return;
    lastOK=Date.now();
    if(baby&&epoch.current!==j.epoch){epoch.current=j.epoch;retry.current=true}
    if(baby&&mediaOk&&j.peerOnline&&(j.restart||retry.current)){
     setPhase("connecting");setOnline(false);
     retry.current=true;const sdp=await offerFor(g);if(!current())return;
     const r=await request({action:"renew",...ticket.current,epoch:epoch.current,sdp});
     if(!current())return;epoch.current=r.epoch;retry.current=false;return;
    }
    if(!baby&&j.offer){
      epoch.current=j.epoch;retry.current=false;setPhase("connecting");setOnline(false);
      await accept(g,j.offer,j.epoch);lastMedia=lastPackets=Date.now();packets=frames=-1;return;
    }
    if(baby&&j.answer&&!answered.current&&pc.current){
      if(!hasIceCandidates(j.answer.sdp)){retry.current=true;warn("Le téléphone parent n’a transmis aucune adresse réseau. Reconnexion en cours.");return}
      setPhase("connecting");
      await pc.current.setRemoteDescription(j.answer);
      if(!current())return;answered.current=true;since.current=Date.now();
    }
    if(!baby&&j.restart){warn("Reconnexion en cours. Vérifie la chambre.");return}
    const now=Date.now(), p=pc.current;
    if(baby&&!mediaOk){
      warn("La caméra ou le micro est suspendu. Garde Dodo au premier plan puis relance la capture.");return;
    }
    if(!j.peerOnline){
      if(connected.current||!baby||answered.current){wasOffline=true;warn("L’autre téléphone ne répond plus. Vérifie la chambre.")}
      else if(!mediaOk)warn("Caméra ou micro suspendu. Reviens sur Dodo.");
      else setPhase("waiting");
      return;
    }
    if(wasOffline){wasOffline=false;lastMedia=lastPackets=now}
    if(!baby&&p?.connectionState==="connected"){
      const stats=await Promise.race([p.getStats(),new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error("Statistiques indisponibles")),3000))]);if(!current())return;
      stats.forEach(r=>{
        if(r.type!=="inbound-rtp")return;
        if(r.kind==="video"&&typeof r.framesDecoded==="number"&&frames!==r.framesDecoded){frames=r.framesDecoded;lastMedia=now}
        if(r.kind==="audio"&&packets!==r.packetsReceived){packets=r.packetsReceived;lastPackets=now}
      });
      if((frames>=0&&now-lastMedia>9500)||(packets>=0&&now-lastPackets>12500)){
        retry.current=true;warn("Le flux est figé. Vérifie la chambre pendant la reconnexion.");return;
      }
    }
    if(p?.connectionState==="connected"&&mediaOk&&!retry.current){
      connected.current=true;since.current=0;setOnline(true);setPhase("connected");setError("");
    }else if(!baby||answered.current){
      if(!since.current)since.current=now;
      if(now-since.current>22000){retry.current=true;warn("Signal perdu. Reconnexion automatique en cours. Si cela persiste, essaie les deux appareils sur le même Wi-Fi.")}
      else if(connected.current)warn("Reprise du flux en cours. Vérifie la chambre.");
    }
   }catch(reason){const e=reason as Error & {status?:number};
     if(!current())return;
     if(e instanceof IceCandidateError){retry.current=true;warn(e.message);return}
     if(e.message==="Statistiques indisponibles"){retry.current=true;warn("Flux non vérifiable. Reconnexion en cours.")}
     if(Date.now()-lastOK>7500||e.status)warn(e.status?e.message:"Réseau indisponible. Nouvelle tentative automatique.");
     if(e.status===403||e.status===404){setEnded(true);stopPoll.current();const old=pc.current;pc.current=null;old?.close();local.current?.getTracks().forEach(t=>t.stop());return}
   }finally{if(current()&&!stopped)timer.current=setTimeout(loop,1800)}
  };
  let stopped=false;
  const watchdog=setInterval(()=>{if(current()&&Date.now()-lastOK>10500)warn("Signal non confirmé. Vérifie la chambre.")},2000);
  const resume=()=>{if(current()&&document.visibilityState==="visible"){
    ctx.current?.resume().catch(()=>{});video.current?.play().catch(()=>{if(!baby)setSoundBlocked(true)});
    if(Date.now()-lastOK>10500)warn("Vérification de la connexion…");
  }};
  window.addEventListener("online",resume);document.addEventListener("visibilitychange",resume);
  stopPoll.current=()=>{stopped=true;clearInterval(watchdog);clearTimeout(timer.current);window.removeEventListener("online",resume);document.removeEventListener("visibilitychange",resume)};
  void loop();
 }
 async function manualRetry(){
  if(busy||videoRecovery.current)return;
  const g=alive.current;
  if(ticket.current.role==="baby"&&local.current?.getTracks().some(t=>t.readyState!=="live"||t.muted)){
   try{
    const s=await navigator.mediaDevices.getUserMedia({audio:{noiseSuppression:false},video:camera?{facingMode:front?"user":"environment",width:{ideal:640},height:{ideal:480},frameRate:{ideal:12,max:15}}:false});
    if(g!==alive.current){s.getTracks().forEach(t=>t.stop());return}
    const previous=local.current;local.current=s;
    previous?.getTracks().forEach(t=>t.stop());ctx.current?.close().catch(()=>{});meterStream(s);
    playPreview(s,true);
   }catch{setError("Capture indisponible. Vérifie les autorisations du micro et de la caméra.");return}
  }
  retry.current=true;setError("Nouvelle tentative de connexion…");
 }
 async function startBaby(){setError("");setBusy(true);const generation=++alive.current;const newRoom=hex(),key=hex();try{
  if(!navigator.mediaDevices?.getUserMedia)throw new Error("Ouvre le CRM dans Safari ou Chrome avec les permissions caméra et micro.");
  const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:false,autoGainControl:true},video:camera?{facingMode:front?"user":"environment",width:{ideal:640},height:{ideal:480},frameRate:{ideal:12,max:15}}:false});if(generation!==alive.current){s.getTracks().forEach(t=>t.stop());return}local.current=s;
  let sdp:RTCSessionDescriptionInit;
  try{sdp=await offerFor(generation)}catch(e){if(!(e instanceof IceCandidateError)||generation!==alive.current)throw e;sdp=await offerFor(generation)}
  if(generation!==alive.current)return;await request({action:"create",room:newRoom,key,epoch:1,sdp});if(generation!==alive.current)return;ticket.current={room:newRoom,key,role:"baby"};setPhase("waiting");meterStream(s);poll(generation)
 }catch(reason){const e=reason as Error & {status?:number};if(generation!==alive.current)return;cleanup(false);setError(e.name==="NotAllowedError"?"Autorise le microphone et la caméra dans ton navigateur, puis réessaie.":e.message||"Impossible de démarrer");setPhase("idle")}finally{setBusy(false)}}
 async function join(){
  setError("");setBusy(true);const generation=++alive.current;
  let key=hex();
  try{
   try{key=sessionStorage.getItem("dodo-parent")||key;sessionStorage.setItem("dodo-parent",key)}catch{/* Option facultative indisponible sur ce navigateur. */}
   const {room:id}=await request({action:"discover",key});
   if(generation!==alive.current)return;
   const j=await request({action:"join",room:id,key,epoch:1});if(generation!==alive.current)return;
   ticket.current={room:id,key,role:"parent"};epoch.current=j.epoch;
   setPhase("connecting");
   if(j.offer){try{await accept(generation,j.offer,j.epoch)}catch(e){
    if(!(e instanceof IceCandidateError)||generation!==alive.current)throw e;
    retry.current=true;setPhase("lost");setOnline(false);setError(e.message);
   }}
   if(generation===alive.current)poll(generation);
  }catch(reason){const e=reason as Error & {status?:number};if(generation!==alive.current)return;cleanup(!!ticket.current.room);setPhase("idle");setError(e.message||"Connexion impossible")}finally{if(generation===alive.current||!ticket.current.room)setBusy(false)}}
 async function toggleAudio(){if(!video.current)return;video.current.muted=!muted;setMuted(!muted);if(muted){try{await video.current.play();setSoundBlocked(false);await ctx.current?.resume();setError("")}catch{setError("Impossible de lire le son. Vérifie ton navigateur.")}}}
 async function enableSound(){if(video.current){video.current.muted=false;setMuted(false);try{await video.current.play();setSoundBlocked(false);await ctx.current?.resume();setError("")}catch{setError("Vérifie le volume du téléphone.")}}}
 const active=phase!=="idle",isBaby=role==="baby",live=phase==="connected"&&online, status=phase==="lost"?"Connexion perdue":live?"En direct":phase==="waiting"?"En attente du parent":phase==="connecting"?"Connexion en cours…":"Prêt";
 return <div className="rpb-dodo"><div className={dim?"shell dim":"shell"}>
 <header><div className="brand"><div className="logo"><Moon size={23} fill="currentColor"/><span>✦</span></div><div><b>dodo<span>.</span></b><small>BABYPHONE</small></div></div><div className="privacy"><ShieldCheck size={16}/> <span>Accès privé</span></div></header>
 {!role?<section className="home">
 <div className="hero"><div className="moon"><Moon size={51} strokeWidth={1.5} fill="#b9a2ff"/><span className="star s1">✦</span><span className="star s2">✧</span><span className="star s3">✦</span></div><h1>Veille sur les<br/>petits sommeils.</h1><p>Deux téléphones, une connexion Internet.<br/>Garde un œil et une oreille sur ton bébé.</p></div>
 <div className="mode-label">Ce téléphone sera…</div>
 <button className="mode" onClick={()=>setRole("baby")}><div className="mode-icon lavender"><Baby size={29}/></div><div><strong>Téléphone bébé</strong><small>Filmer et écouter dans la chambre</small></div><span className="mode-go">›</span></button>
 <button className="mode" onClick={()=>setRole("parent")}><div className="mode-icon teal"><Smartphone size={27}/></div><div><strong>Téléphone parent</strong><small>Regarder et écouter à distance</small></div><span className="mode-go">›</span></button>
 <div className="how"><div><Wifi size={19}/><span>Wi-Fi ou 4G/5G</span></div><div><ShieldCheck size={19}/><span>Compte privé</span></div><div><Video size={19}/><span>Sans enregistrement</span></div></div>
 </section>:<section className="panel">
 <button className="back" onClick={reset}><ArrowLeft size={17}/> {active?"Quitter la session":"Retour"}</button>
 <div className="mode-head"><div className={"mode-icon "+(isBaby?"lavender":"teal")}>{isBaby?<Baby size={26}/>:<Smartphone size={26}/>}</div><div><h1>{isBaby?"Mode bébé":"Mode parent"}</h1><p>{isBaby?"Le téléphone dans la chambre":"Le téléphone avec toi"}</p></div></div>
 {!active?<div className="setup">
  {isBaby?<><h2>Préparer la surveillance</h2><button className="setting" onClick={()=>setCamera(!camera)}><div className="setting-icon">{camera?<Video/>:<VideoOff/>}</div><div><strong>Caméra</strong><small>{camera?"Vidéo et audio":"Audio uniquement"}</small></div><div className={"switch "+(camera?"on":"")}/></button>{camera&&<button className="setting" onClick={()=>setFront(!front)}><div className="setting-icon"><Smartphone/></div><div><strong>Caméra {front?"avant":"arrière"}</strong><small>Toucher pour changer</small></div><span className="mode-go">↻</span></button>}<div className="setting"><div className="setting-icon"><Mic/></div><div><strong>Microphone</strong><small>Activé pendant la surveillance</small></div><Check size={19} color="#7ed9ad"/></div><button className="primary" disabled={busy} onClick={startBaby}>{busy?"Préparation…":"Démarrer le babyphone"}<Radio size={19}/></button></>:<><h2>Connecter les téléphones</h2><p>Démarre la caméra sur l’autre téléphone avec ton compte CRM, puis rejoins la session.</p><button className="primary" disabled={busy} onClick={join}>{busy?"Connexion…":"Se connecter"}<Link2 size={19}/></button></>}
 </div>:<>
 <div className={"status "+(phase==="lost"?"danger":live?"live":"")}><i/>{status}<span>{String(Math.floor(elapsed/60)).padStart(2,"0")}:{String(elapsed%60).padStart(2,"0")}</span></div>
 {!isBaby&&soundBlocked&&<button className="primary" onClick={enableSound}>Réactiver la lecture et le son</button>}
 {phase==="lost"&&<div role="alert" className="error"><AlertTriangle size={19}/>{error||"Vérifie la chambre."}</div>}
 {phase==="lost"&&!ended&&<button className="primary" disabled={busy} onClick={manualRetry}>Relancer le flux</button>}
 <div className={"awake "+wake} role="status">
 {wake==="active"?<><Monitor size={17}/>Écran maintenu allumé · garde Dodo ouvert</>:wake==="pending"?<>Maintien de l’écran en cours…</>:<>
 <div><AlertTriangle size={18}/><strong>La mise en veille reste possible</strong></div>
 <p>Sur iPhone, ouvre Réglages → Luminosité et affichage → Verrouillage automatique → Jamais, si disponible. Reviens ensuite sur Dodo.</p>
 {wake!=="unsupported"&&<button className="secondary" onClick={()=>awake.current?.retry()}>Réessayer</button>}</>}
 </div>
 <div className={"monitor "+(screen?"expanded":"")}><video style={{filter:night?"grayscale(1) brightness("+gain+"%) contrast("+contrast+"%)":"none"}} ref={video} muted={isBaby||muted} autoPlay playsInline className={(isBaby?camera:remoteVideo)?"":"hidden"}/>{!(isBaby?camera:remoteVideo)&&<div className="monitor-empty"><div className="monitor-orb"><Mic size={34}/></div><strong>{isBaby?"Surveillance audio":live?"Écoute audio":"En attente du flux"}</strong><small>{live?"Microphone connecté":"Le son sera transmis dès la connexion"}</small></div>}{isBaby&&camera&&<div className="live-tag">APERÇU LOCAL</div>}{!isBaby&&remoteVideo&&<button className="fullscreen" onClick={()=>setScreen(!screen)} aria-label="Agrandir"><Maximize size={20}/></button>}</div>
 {(isBaby?camera:remoteVideo)&&<>
 {previewIssue&&<p role="status" className="session-note">{previewIssue}</p>}
 <button className="secondary" disabled={busy||ended} onClick={()=>playPreview(isBaby?local.current:remote.current,isBaby)}><Video size={18}/> Réactiver l’image</button>
 {isBaby&&<button className="secondary" disabled={busy||ended} onClick={()=>void restartVideo()}><Radio size={18}/> {busy?"Reprise en cours…":"Relancer la caméra"}</button>}
 </>}
 {(isBaby?camera:remoteVideo)&&<section className="night">
 <button className="setting" role="switch" aria-checked={night} onClick={()=>setNight(n=>!n)}>
 <span className="setting-icon"><Moon size={21}/></span><div><strong>Mode nuit</strong><small>{isBaby?"Aperçu sur ce téléphone":"Éclaircir la vidéo en noir et blanc"}</small></div>
 <span className={"switch "+(night?"on":"")}/></button>
 {night&&<div className="sliders">
 <label htmlFor="gain">Luminosité <output>{gain} %</output></label>
 <input id="gain" type="range" min="100" max="500" step="10" value={gain} onChange={e=>setGain(Number(e.target.value))}/>
 <label htmlFor="contrast">Contraste <output>{contrast} %</output></label>
 <input id="contrast" type="range" min="80" max="160" step="2" value={contrast} onChange={e=>setContrast(Number(e.target.value))}/>
 <p>Une faible lumière est nécessaire. Le réglage s’applique uniquement à cet écran.</p>
 </div>}</section>}
 <div className="audio-card"><div className="audio-info"><Mic size={20}/><div><strong>Niveau sonore</strong><small>{level>22?"Activité sonore détectée":"Ambiance calme ou micro silencieux"}</small></div></div><div className="bars">{Array.from({length:28},(_,i)=><i key={i} style={{opacity:i<Math.max(1,level/100*28)?1:.18,background:i>19?"#ffbb82":"#9d87f5"}}/>)}</div></div>
 {isBaby&&phase==="waiting"&&<div className="pair"><b>Connexion du parent</b><p>Sur le second téléphone, ouvre le CRM avec ton compte, puis choisis Personnel → Babyphone → Téléphone parent.</p></div>}
 {!isBaby&&<div className="button-row"><button onClick={enableSound}><Volume2 size={18}/> Activer le son</button><button onClick={toggleAudio}>{muted?<VolumeX size={18}/>:<Volume2 size={18}/>} {muted?"Réactiver":"Couper le son"}</button></div>}
 {isBaby&&<button className="secondary" onClick={()=>setDim(!dim)}>{dim?<Sun size={18}/>:<Moon size={18}/>} {dim?"Éclaircir l’écran":"Assombrir l’écran"}</button>}
 <button className="stop" onClick={reset}>{isBaby?"Arrêter la surveillance":"Quitter l’écoute"}</button>
 <p className="session-note">Laisse Dodo au premier plan sur les deux appareils. Ne verrouille pas les écrans.</p>
 </>}
 {error&&phase!=="lost"&&<div role="alert" className="error"><AlertTriangle size={19}/><span>{error}</span></div>}
 </section>}
 <footer><Heart size={14}/> Espace personnel · Relais Pare-Brise<p>Ne remplace pas la surveillance d’un adulte. Garde le téléphone et son câble hors de portée du bébé. Quitter ce module coupe la transmission.</p></footer>
 </div></div>
}
