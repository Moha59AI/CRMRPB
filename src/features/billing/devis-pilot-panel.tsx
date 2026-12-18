import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/lib/supabase';
import type { Lead } from '@/types';
import { checkQuote, euro, localQuoteDates, type QuoteDraft, type QuoteLine } from '../../../supabase/functions/_shared/quote-pilot';

type Stored = { id:string; data:QuoteDraft; version:number; state:'local'|'sending'|'synced'|'review'; onify_code:string|null; onify_total_ttc:number|null };
type Listing = { contactReady:boolean; previewOnly:boolean; drafts:Stored[]; imported:{id:string;quote_number:string;status:string;amount_ttc:number}[] };
type Reply = {draft?:Stored; message?:string};
const ligne = (designation='',price='',quantity='1',unit='u.'):QuoteLine => ({designation,price,quantity,unit,tax:'20',description:''});
const start = (lead:Lead):QuoteDraft => ({title:['Remplacement vitrage',lead.vehicle_make,lead.vehicle_model].filter(Boolean).join(' · ').slice(0,130), ...localQuoteDates(), lines:[ligne()]});
const template = () => [ligne('Pare-brise (référence à préciser)'),ligne('Produits connexes','21,99'),ligne('Kit de collage','66'),ligne('Main-d’œuvre T2','94,99','','h'),ligne('Participation recyclage des déchets','8,99')];
const formatStatus=(s:string)=>({draft:'Brouillon',sent:'Envoyé',accepted:'Accepté',signed:'Signé',rejected:'Refusé',expired:'Expiré',converted:'Converti'}[s]??s);

async function call<T>(action:string,leadId:string,rest:Record<string,unknown>={}):Promise<T> {
  const {data,error}=await supabase.functions.invoke('crm-quote-pilot',{body:{action,leadId,...rest}});
  if(error) {
    const response=error.context;
    if(response instanceof Response) {
      const body=await response.json().catch(()=>null);
      if(body?.message) throw new Error(body.message);
    }
    throw new Error('Module devis indisponible. Réessaie ou contacte un administrateur.');
  }
  return data as T;
}

export function DevisPilotPanel({lead}:{lead:Lead}) {
  const qc=useQueryClient();
  const key=['crm-quote-pilot',lead.id];
  const result=useQuery({queryKey:key,queryFn:()=>call<Listing>('list',lead.id),retry:false});
  const [present,setPresent]=useState(false);
  const [saved,setSaved]=useState<Stored|null>(null);
  const [draft,setDraft]=useState(()=>start(lead));
  const [dirty,setDirty]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const [message,setMessage]=useState('');
  let totals:ReturnType<typeof checkQuote>['totals']|null=null;
  try {totals=checkQuote(draft).totals;} catch { /* only show totals for a valid draft */ }
  const action=useMutation({mutationFn:async(verb:'save'|'push')=>{
    if(verb==='save') {checkQuote(draft);return call<Reply>(verb,lead.id,{id:saved?.id,version:saved?.version,draft});}
    if(!saved||dirty||!confirm) throw new Error('Enregistre et confirme le brouillon avant de le créer dans Onify.');
    return call<Reply>('push',lead.id,{id:saved.id,version:saved.version});
  },onSuccess:(r)=>{
    if(r.draft){setSaved(r.draft);setDraft(r.draft.data);setDirty(false);}
    setMessage(r.message??'Brouillon enregistré dans le CRM.');
    setConfirm(false);
    void qc.invalidateQueries({queryKey:key});
  },onError:(e)=>{setMessage(e.message);setConfirm(false);void qc.invalidateQueries({queryKey:key});}});
  const edit=(patch:Partial<QuoteDraft>)=>{setDraft(v=>({...v,...patch}));setDirty(true);setConfirm(false);setMessage('');};
  const open=(row?:Stored)=>{setSaved(row??null); setDraft(row?.data??start(lead));setDirty(false);setConfirm(false);setPresent(true);setMessage('');};
  const setLine=(i:number,patch:Partial<QuoteLine>)=>edit({lines:draft.lines.map((l,j)=>i===j?{...l,...patch}:l)});
  const locked=Boolean(saved && saved.state!=='local')||action.isPending;
  return <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-label="Devis de ce dossier">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="flex items-center gap-2 text-base font-semibold"><FileText className="size-4"/> Devis</h2><p className="text-sm text-muted-foreground">Prépare le devis ici. Onify garde la finalisation et l’envoi au client.</p></div>
      {!present && result.isSuccess && <Button onClick={()=>open()}><Plus className="mr-1 size-4"/> Nouveau devis</Button>}
    </div>
    {result.isLoading && <p role="status">Chargement des devis…</p>}
    {result.isError && <p role="alert" className="text-sm">{result.error.message} <Button size="sm" variant="ghost" onClick={()=>void result.refetch()}>Réessayer</Button></p>}
    {result.data?.previewOnly && <p className="text-sm text-muted-foreground">Mode test : les brouillons restent dans le CRM. Aucun appel de création vers Onify.</p>}
    {result.data?.drafts.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
      <div><p className="font-medium">{row.data.title}</p><p className="text-sm text-muted-foreground">{row.state==='local'?'Brouillon CRM':row.state==='synced'?'Brouillon Onify · '+row.onify_code:'À vérifier dans Onify avant tout nouvel essai'}</p></div>
      <Button variant="outline" size="sm" disabled={dirty||action.isPending} onClick={()=>open(row)}>{row.state==='local'?'Modifier':'Voir'}</Button>
    </div>)}
    {present && <form className="space-y-3 rounded-lg border p-3" onSubmit={e=>{e.preventDefault();setMessage('');action.mutate('save');}}>
      <fieldset disabled={locked} className="space-y-3 disabled:opacity-70">
        <label className="block text-sm">Objet<Input value={draft.title} maxLength={130} onChange={e=>edit({title:e.target.value})}/></label>
        <div className="grid gap-2 sm:grid-cols-2"><label className="text-sm">Date du devis<Input type="date" value={draft.date} onChange={e=>edit({date:e.target.value})}/></label><label className="text-sm">Valable jusqu’au<Input type="date" value={draft.validUntil} onChange={e=>edit({validUntil:e.target.value})}/></label></div>
        {draft.lines.length===1 && !draft.lines[0].designation && <Button variant="outline" type="button" onClick={()=>edit({lines:template()})}>Reprendre les lignes pare-brise</Button>}
        <ol className="space-y-2">{draft.lines.map((l,i)=><li className="space-y-2 rounded-md border p-2" key={i}>
          <div className="flex items-end gap-2"><label className="flex-1 text-sm">Désignation · ligne {i+1}<Input required value={l.designation} maxLength={150} onChange={e=>setLine(i,{designation:e.target.value})}/></label>
          <Button type="button" size="icon" variant="ghost" aria-label={'Supprimer la ligne '+(i+1)} disabled={draft.lines.length===1} onClick={()=>edit({lines:draft.lines.filter((_,j)=>j!==i)})}><Trash2 className="size-4"/></Button></div>
          <label className="block text-sm">Détail ou référence<Input value={l.description} maxLength={350} onChange={e=>setLine(i,{description:e.target.value})}/></label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="text-sm">Quantité<Input required inputMode="decimal" value={l.quantity} onChange={e=>setLine(i,{quantity:e.target.value})}/></label>
            <label className="text-sm">Prix unitaire HT<Input required inputMode="decimal" value={l.price} onChange={e=>setLine(i,{price:e.target.value})}/></label>
            <label className="text-sm">Unité<select className="block h-10 w-full rounded-md border bg-background px-2" value={l.unit} onChange={e=>setLine(i,{unit:e.target.value})}><option>u.</option><option>h</option></select></label>
            <label className="text-sm">TVA<select className="block h-10 w-full rounded-md border bg-background px-2" value={l.tax} onChange={e=>setLine(i,{tax:e.target.value})}>{['20','10','5.5','0'].map(x=><option key={x} value={x}>{x} %</option>)}</select></label>
          </div>
        </li>)}</ol>
        <div className="flex flex-wrap gap-2"><Button variant="outline" type="button" disabled={draft.lines.length>=30} onClick={()=>edit({lines:[...draft.lines,ligne()]})}>Ajouter une ligne</Button>
        {!draft.lines.some(x=>/gel capteur/i.test(x.designation)) && <Button variant="outline" type="button" disabled={draft.lines.length>=30} onClick={()=>edit({lines:[draft.lines[0],ligne('Gel capteur de pluie','25'),...draft.lines.slice(1)]})}>Ajouter le gel capteur</Button>}</div>
      </fieldset>
      {totals && <p className="text-sm">HT {euro(totals.ht)} · TVA {euro(totals.vat)} · <strong>TTC {euro(totals.ttc)}</strong></p>}
      {message && <p role="status" className="text-sm">{message}</p>}
      <div className="flex flex-wrap gap-2">
        {!locked && <Button type="submit">Enregistrer le brouillon</Button>}
        {!dirty && saved?.state==='local' && !result.data?.previewOnly && result.data?.contactReady &&
          <Button type="button" variant="outline" disabled={action.isPending} onClick={()=>setConfirm(true)}>Créer le brouillon dans Onify</Button>}
        {saved?.state==='synced' && <a className="self-center text-sm underline" href="https://app.onify.fr/devis/dashboard" target="_blank" rel="noreferrer">Ouvrir les devis Onify</a>}
        <Button type="button" variant="ghost" disabled={action.isPending} onClick={()=>{if(!dirty||window.confirm('Fermer sans enregistrer ?')){setPresent(false);setDirty(false);}}}>Fermer</Button>
      </div>
      {!result.data?.contactReady && <p className="text-sm text-muted-foreground">Le contact Onify n’est pas encore rattaché à cette fiche. Tu peux conserver le brouillon dans le CRM.</p>}
      {confirm && <div role="group" aria-label="Confirmation du brouillon Onify" className="space-y-2 rounded-lg border bg-muted p-3 text-sm"><p>Créer un brouillon non envoyé pour ce contact ? Le lien reste sur cette fiche CRM ; le rattachement au dossier Glass n’est pas garanti.</p>
        <Button type="button" disabled={action.isPending} onClick={()=>action.mutate('push')}>Confirmer la création</Button> <Button type="button" variant="ghost" onClick={()=>setConfirm(false)}>Annuler</Button></div>}
    </form>}
    <details className="text-sm"><summary className="cursor-pointer">Devis Onify du client (tous ses dossiers)</summary>
      {!result.data?.imported.length ? <p className="mt-2 text-muted-foreground">Aucun devis importé pour ce client.</p> : <ul className="mt-2 space-y-1">
        {result.data.imported.map(q=><li key={q.id}>{q.quote_number} · {formatStatus(q.status)} · {euro(Math.round(q.amount_ttc*100))} TTC</li>)}</ul>}
    </details>
  </section>;
}
