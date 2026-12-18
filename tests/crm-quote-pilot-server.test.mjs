import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const makeId=(i)=>'00000000-0000-0000-0000-'+String(i).padStart(12,'0');
const testIds={workspace:makeId(1),actor:makeId(2),lead:makeId(3),draft:makeId(4),contact:makeId(5)};
const sample={title:'DEVIS TEST',date:'2026-12-18',validUntil:'2027-01-17',lines:[{designation:'Pose',description:'',quantity:'1',price:'25',tax:'20',unit:'h'}]};
const original=await readFile(new URL('../supabase/functions/crm-quote-pilot/index.ts',import.meta.url),'utf8');

test('pilot server: unauthorized users blocked; isolated push creates only one provisional document',async()=>{
 const ids=testIds;
 const vals={ONIFY_QUOTES_PILOT_WORKSPACE:ids.workspace,ONIFY_QUOTES_PILOT_ALLOW_PUSH:'false',ONIFY_QUOTES_EXPECTED_TEST_COMPANY_ID:'555',SUPABASE_URL:'http://unused',SUPABASE_SERVICE_ROLE_KEY:'server-test-only',SUPABASE_ANON_KEY:'test'};
 let actor=ids.actor,enabled=true,role='admin',zone=true,remoteCalls=[],draftRows=[], transient=false, handler;
 const rows={workspaces:[{id:ids.workspace,est_zone_test:zone}],profiles:[{id:ids.actor,workspace_id:ids.workspace,role}],leads:[{id:ids.lead,workspace_id:ids.workspace,contact_id:ids.contact,archived_at:null}],contacts:[{id:ids.contact,workspace_id:ids.workspace,onify_customer_id:'8'}],crm_quote_drafts:draftRows,quotes:[]};
 function query(tab){
  let filters=[], action='select', val={};
  const calc=()=>{
   const rr=rows[tab];
   if(action==='insert'){const row={id:ids.draft,version:1,state:'local',...val};rr.push(row);return {data:[row]};}
   const found=rr.filter(x=>filters.every(([k,v])=>x[k]===v));
   if(action==='update')found.forEach(x=>Object.assign(x,val));
   return {data:found.map(x=>({...x}))};
  };
  return {select(){return this;},order(){return this;},limit(){return this;},not(){return this;},
    eq(k,v){filters.push([k,v]);return this;},match(o){filters.push(...Object.entries(o));return this;},
    update(o){action='update';val=o;return this;},insert(o){action='insert';val=o;return this;},
    async maybeSingle(){return {data:calc().data[0]??null};},async single(){return this.maybeSingle();},
    then(resolve,reject){return Promise.resolve(calc()).then(resolve,reject);}};
 }
 const from=(name)=>Object.fromEntries(['select','insert','update'].map(op=>[op,(...args)=>query(name)[op](...args)]));
 globalThis.__quoteTest={vals,query:from, getUser:()=>({data:{user:{id:ids.actor}}}),rpc:(n)=>({data:n==='utilisateur_effectif'?actor:n==='autorise_zone_test'?enabled:'mock-key'}),setHandler:x=>handler=x,
 fetch:async(url,params)=>{assert.match(url,/^https:\/\/app\.onify\.fr\/api\//);remoteCalls.push([params.method,url]);
   if(url.endsWith('/tokens/test'))return Response.json({data:{company_id:555}});
   if(params.method==='POST') {const p=JSON.parse(params.body);assert.equal(p.contact_id,8);assert.equal(p.objet,'DEVIS TEST');if(transient) throw new Error('timeout');}
   return Response.json({data:{quote_id:14,code:'PROV-TEST',statut:'Brouillon',contact_id:8,montant_ttc:30,signe:false}},{status:params.method==='POST'?201:200});
 }};
 try{
   const url=new URL('../supabase/functions/_shared/quote-pilot.ts',import.meta.url).href;
   const injected=original.replace(/^import .*createClient.*$/m,'const h=globalThis.__quoteTest; const createClient=()=>({from:h.query,rpc:h.rpc,auth:{getUser:h.getUser}});const Deno={env:{get:k=>h.vals[k]},serve:h.setHandler};const fetch=h.fetch;').replace('../_shared/quote-pilot.ts',url);
   const ts=(await import('typescript')).default;
   const js=ts.transpileModule(injected,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
   await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
   async function run(action,rest={},token='test'){const response=await handler(new Request('https://function.test/',{method:'POST',headers:{Authorization:token?'Bearer '+token:''},body:JSON.stringify({action,leadId:ids.lead,...rest})}));return [response.status,await response.json()];}
   assert.equal((await run('list',{},''))[0],401);
   rows.profiles[0].role='advisor';assert.equal((await run('list'))[0],403);rows.profiles[0].role='admin';
   rows.workspaces[0].est_zone_test=false;assert.equal((await run('list'))[0],403);rows.workspaces[0].est_zone_test=true;
   enabled=false;assert.equal((await run('list'))[0],403);enabled=true;
   actor=makeId(9);assert.equal((await run('list'))[0],403);actor=ids.actor;
   assert.equal((await run('list',{leadId:makeId(9)}))[0],404);
   const [status,created]=await run('save',{draft:sample});assert.equal(status,200);
   const ref={id:created.draft.id,version:created.draft.version};
   assert.equal((await run('push',ref))[0],403);assert.equal(remoteCalls.length,0);
   delete vals.ONIFY_QUOTES_PILOT_WORKSPACE;
   assert.equal((await run('list'))[1].previewOnly,true);
   vals.ONIFY_QUOTES_PILOT_ALLOW_PUSH='true';
   assert.equal((await run('push',ref))[0],403);
   vals.ONIFY_QUOTES_PILOT_WORKSPACE=ids.workspace;
   vals.ONIFY_QUOTES_PILOT_ALLOW_PUSH='true';
   const [a,b]=await Promise.all([run('push',ref),run('push',ref)]);
   assert.deepEqual([a[0],b[0]].sort(),[200,409]);
   assert.equal(draftRows[0].state,'synced');
   assert.equal(remoteCalls.filter(([m])=>m==='POST').length,1);
   assert.equal((await run('save',{...ref,draft:sample}))[0],409);
   draftRows.splice(0);transient=true;
   const [,second]=await run('save',{draft:sample});
   const secondRef={id:second.draft.id,version:second.draft.version};
   assert.equal((await run('push',secondRef))[1].draft.state,'review');
   assert.equal((await run('push',secondRef))[0],409);
 }finally{delete globalThis.__quoteTest;}
});
