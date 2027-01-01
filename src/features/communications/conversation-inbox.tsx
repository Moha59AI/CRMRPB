import { useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, MessageSquare, Search } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fondDepuis } from '@/features/dossier/dossier-constants';
import type { Communication } from '@/types';
import { inboxQueryMatches, needsManualReview, type InboxThread } from './inbox-model';

type Props = {
  threads: InboxThread[];
  renderEvent: (c:Communication)=>ReactNode;
};

export function ConversationInbox({threads,renderEvent}:Props){
  const [query,setQuery]=useState('');
  const [reviewOnly,setReviewOnly]=useState(false);
  const [selected,setSelected]=useState<string|null>(null);
  const location=useLocation();
  const pending=(thread:InboxThread)=>thread.events.filter(needsManualReview).length;
  const visible=useMemo(()=>threads.filter(t=>inboxQueryMatches(t,query)&&(!reviewOnly||t.events.some(needsManualReview))),[threads,query,reviewOnly]);
  const active=visible.find(t=>t.key===selected);
  return <section aria-label="Conversations" className="min-h-0 min-w-0 flex-1 overflow-hidden">
    <div className="grid h-full min-h-0 min-w-0 gap-0 lg:grid-cols-[minmax(245px,0.8fr)_minmax(0,1.35fr)]">
      <aside className={cn('min-w-0 min-h-0 flex flex-col overflow-hidden border-border bg-background/70 lg:border-r',active?'hidden lg:flex':'flex')}>
        <div className="space-y-1.5 border-b border-border p-2 lg:p-3">
          <div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden/><Input className="min-h-11 rounded-xl pl-9" aria-label="Rechercher dans les conversations chargées" placeholder="Nom, téléphone, plaque, réf. Onify" value={query} onChange={e=>{setQuery(e.target.value);setSelected(null);}}/></div>
          <Button type="button" size="sm" variant={reviewOnly?'default':'outline'} aria-pressed={reviewOnly} className="min-h-11 rounded-full" onClick={()=>{setReviewOnly(x=>!x);setSelected(null);}}>SMS reçus / manqués · {threads.reduce((n,t)=>n+pending(t),0)}</Button>
          <p className="text-xs leading-relaxed text-muted-foreground">SMS entrants, appels manqués et vocaux Onoff chargés. Leur traitement n’est pas mesuré ici.</p>
        </div>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-2 space-y-2">
          {visible.map(t=>{const last=t.events[0]; const count=pending(t);return <button key={t.key} type="button" aria-pressed={active?.key===t.key} onClick={()=>setSelected(t.key)} className={cn('flex min-h-20 w-full min-w-0 items-start gap-2 rounded-xl border bg-card p-3 text-left shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',active?.key===t.key?'border-primary bg-primary/5':'border-border')}>
            <div className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold">{t.name}</span><span className="block break-all text-xs text-muted-foreground">{t.phone??'Numéro non disponible'}</span><span className="mt-1 line-clamp-2 max-h-8 overflow-hidden break-words text-xs leading-4 text-muted-foreground">{last.content||last.subject||'Communication'}</span><time className="mt-1 block text-xs text-muted-foreground">{new Date(last.created_at).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'})}</time></div>
            {count>0&&<span className="shrink-0 rounded-full bg-urgent-soft px-2 py-1 text-[11px] font-semibold text-urgent" aria-label={`${count} SMS reçus, appels manqués ou vocaux`}>{count}</span>}
          </button>;})}
          {!visible.length&&<p className="p-4 text-sm text-muted-foreground">Aucun échange ne correspond aux filtres chargés.</p>}
        </div>
      </aside>
      <div className={cn('min-h-0 min-w-0 flex-col overflow-hidden bg-card',active?'flex':'hidden lg:flex')}>
        {active?<>
          <div className="flex shrink-0 min-w-0 items-start gap-2 border-b border-border px-3 py-3">
            <Button className="shrink-0 min-h-11 min-w-11 lg:hidden" type="button" size="icon" variant="ghost" aria-label="Retour à la boîte de réception" onClick={()=>setSelected(null)}><ArrowLeft className="size-5"/></Button>
            <div className="min-w-0 flex-1"><h2 className="break-words font-semibold">{active.name}</h2><p className="break-all text-xs text-muted-foreground">{active.phone??'Numéro non disponible'}</p><p className="text-xs text-muted-foreground">{active.events.length} échanges chargés</p></div>
            {active.contactId&&<Button asChild size="sm" variant="outline" className="shrink-0 rounded-full"><Link to={`/clients/${active.contactId}`} state={{background:fondDepuis(location)}}>Client <ArrowRight className="size-4"/></Link></Button>}
          </div>
          <div className="min-w-0 border-b border-border px-3 py-2 text-xs">
            {active.leadIds.length>1&&<p className="font-medium text-muted-foreground">Plusieurs dossiers liés : choisissez le bon véhicule.</p>}
            {active.details.map(d=><p key={d} className="break-words text-muted-foreground">{d}</p>)}
            {active.leadIds.length>0&&<div className="flex flex-wrap gap-1 mt-1">{active.leadIds.map((id,i)=><Button asChild size="sm" variant="ghost" key={id}><Link to={`/interventions/${id}`} state={{background:fondDepuis(location)}}>Dossier {active.leadIds.length>1?i+1:''}<ArrowRight className="size-3"/></Link></Button>)}</div>}
            {!active.contactId&&!active.leadIds.length&&<p className="text-muted-foreground">Aucun dossier ouvrable : aucun lien supposé.</p>}
          </div>
          <div aria-label="Historique chronologique" className="min-h-0 flex-1 overflow-y-auto bg-muted/25 p-3 space-y-2">
            {[...active.events].reverse().map(e=><div key={e.id} className={cn('min-w-0 max-w-full sm:max-w-[88%]',e.direction==='outbound'?'ml-auto':'mr-auto')}>
              {renderEvent(e)}
            </div>)}
          </div>
        </>:<div className="flex flex-1 min-h-0 items-center justify-center p-8 text-center text-muted-foreground"><div><MessageSquare className="mx-auto mb-2 size-8" aria-hidden/><p className="font-medium">Choisissez une conversation</p><p className="text-sm">Les échanges restent rattachés à leurs dossiers d’origine.</p></div></div>}
      </div>
    </div>
  </section>;
}
