import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { documentSmsHandler } from '../supabase/functions/_shared/onoff-documents.mjs';

const db='https://mock.invalid';
const route={targetId:randomUUID(),hook:'https://hook.eu2.make.com/'+'a'.repeat(32),key:'k'.repeat(32)};
const actor=randomUUID(), workspace=randomUUID(), lead=randomUUID(), doc=randomUUID(), attempt=randomUUID();
const fake='AB_-'.repeat(6), link='https://crm.relaisparebrise.fr/d/'+fake;
const record={installation:randomUUID(),line:'33700000001',member:'fake-person',email:'mock@example.invalid',
  request:null,status:null,missing:[],expires:null,phone:'+33639980002'};
const input={lead_id:lead,phone:record.phone,kind:'request',request_id:null,link:null};
const bearer='Bearer fake.jwt.local';
const portal='https://crm.relaisparebrise.fr';
const sha=t=>createHash('sha256').update(t).digest('hex');

function mock(overrides={}) {
  const calls=[], sends=[], gate=[], writes=[];
  const opts={row:{...record},route,role:'advisor',member:record.member,...overrides};
  let reserved=false, state=null;
  const fetcher=async (address,options)=>{
    const url=new URL(address);
    const data=options.body?JSON.parse(options.body):null;
    const endpoint=url.pathname.split('/').pop();
    calls.push(endpoint);
    if(url.origin==='https://hook.eu2.make.com'){
      sends.push({url:url.href,options,data});
      if(opts.timeout) throw new Error('Simulated timeout: '+link);
      if(opts.receipt) state='confirmed';
      return new Response('Accepted',{status:opts.code??200});
    }
    if(url.origin==='https://public-apigateway.onoffapp.net') {
      if(url.pathname.includes('/numbers/')) return Response.json({id:record.line,userIdRef:opts.member});
      return Response.json({id:opts.member,email:record.email});
    }
    if(url.origin!==db) throw new Error('unexpected origin');
    if(endpoint==='user') return Response.json({id:actor});
    if(endpoint==='profiles') return Response.json([{workspace_id:workspace,role:opts.role}]);
    if(endpoint==='vault_read_secret') return Response.json(data.secret_name==='onoff_make_docs_'+workspace
      ? (opts.route?JSON.stringify(opts.route):null):'fake-api-key');
    if(endpoint==='onoff_document_gate'){
      gate.push(data);
      if(data.p_action==='preview') return Response.json(opts.row);
      if(data.p_action==='reserve'){
        if(reserved) return Response.json({error:'recent'});
        reserved=true;state='reserved';return Response.json({ok:true});
      }
      if(opts.bindFail) return Response.json({error:'changed'});
      state='dispatching';
      return Response.json({ok:true});
    }
    if(endpoint==='create_client_document_request'||endpoint==='renew_client_document_request_link') {
      writes.push({endpoint,options,data});return Response.json([{request_id:doc,access_token:fake}]);
    }
    if(endpoint==='onoff_document_dispatch'){
      if(url.searchParams.get('actor_id')!=='eq.'+actor) throw new Error('wrong actor');
      if(options.method==='PATCH'){
        if(url.searchParams.get('state')==='eq.'+state)state=data.state;
        return new Response(null,{status:204});
      }
      return Response.json([{state}]);
    }
    throw new Error('Unexpected request');
  };
  const handler=documentSmsHandler(db,'fixture-service',fetcher,async()=>{});
  async function run(body,headers={}) {
    const response=await handler(new Request(db+'/functions/v1/onoff-documents',{
      method:'POST',headers:{Authorization:bearer,Origin:portal,...headers},body:JSON.stringify(body),
    }));
    return response.ok?response.json():{code:response.status};
  }
  const preview=(values={})=>run({...input,...values,action:'preview'});
  const send=(snapshot,values={})=>run({...input,...values,action:'send',attempt_id:attempt,snapshot});
  const status=()=>run({action:'status',attempt_id:attempt});
  return {run,opts,preview,send,status,sends,calls,gate,writes};
}

test('absent route, forged origin, missing authentication and disallowed role never dispatch',async()=>{
  const f=mock({route:null});
  assert.equal((await f.preview()).status,'disabled');
  assert.equal((await f.run({...input,action:'preview'},{Origin:'https://external.invalid'})).code,403);
  assert.equal((await f.run({...input,action:'preview'},{Authorization:''})).code,401);
  f.opts.role='technician';
  assert.equal((await f.preview()).code,403);
  assert.equal(f.writes.length+f.sends.length,0);
});

test('preview has no token, writes or provider calls, and send checks JWT, assignment, digest and scope',async()=>{
  const f=mock({receipt:true});
  const preview=await f.preview();
  assert.equal(preview.status,'ready');
  assert.ok(!JSON.stringify(preview).includes(fake));
  assert.equal(f.sends.length+f.writes.length,0);
  assert.equal(f.calls.includes(record.line),false);
  assert.deepEqual(await f.send(preview.snapshot),{status:'submitted'});
  assert.equal(f.writes[0].options.headers.Authorization,bearer);
  assert.equal(f.writes[0].endpoint,'create_client_document_request');
  assert.equal(f.gate.at(-1).p_hash,sha(fake));
  assert.equal(f.gate.at(-1).p_request,doc);
  assert.ok(f.gate.every(b=>b.p_actor===actor&&b.p_lead===lead&&b.p_target===route.targetId));
  assert.equal(f.sends.length,1);
  const post=f.sends[0];
  assert.deepEqual(post.data,{from:'+'+record.line,to:record.phone,message:preview.message.replace('[lien privé]',link)});
  assert.equal(post.url,route.hook);
  assert.deepEqual(post.options.headers,{'Content-Type':'application/json','x-make-apikey':route.key});
  assert.equal(post.options.redirect,'error');
  assert.deepEqual(await f.status(),{status:'confirmed'});
  assert.equal(f.sends.length,1);
});

test('duplicate submissions create one link and one POST, and Accepted alone is not confirmation',async()=>{
  const f=mock();
  const {snapshot}=await f.preview();
  const results=await Promise.all([f.send(snapshot),f.send(snapshot,{attempt_id:randomUUID()})]);
  assert.deepEqual(results.map(r=>r.status).sort(),['blocked','submitted']);
  assert.equal(f.writes.length,1);assert.equal(f.sends.length,1);
  assert.equal((await f.status()).status,'submitted');
});

test('existing portal link is bound to the exact request, renewal preserves the request ID',async()=>{
  const row={...record,request:doc,status:'open',missing:['registration']};
  for(const kind of ['link','reminder','followup']){
    const f=mock({row});
    const fields={kind,request_id:doc,link:kind==='link'?link:null};
    const p=await f.preview(fields);
    assert.ok(p.message.includes('carte grise'));
    assert.equal((await f.send(p.snapshot,fields)).status,'submitted');
    if(kind==='link') {
      assert.equal(f.writes.length,0); assert.equal(f.gate[0].p_hash,sha(fake));
    } else assert.deepEqual(f.writes[0].data,{p_request_id:doc});
    assert.equal(f.sends.length,1);
  }
});

test('no SMS on a changed contact, previous member, opt-out, stale link, forged body or foreign hook',async()=>{
  for (const fail of ['moved','phone','optout','expired','line','tampered','hook','bind']){
    const f=mock(); const {snapshot}=await f.preview();
    if(fail==='moved')f.opts.row.request=doc;
    if(fail==='phone')f.opts.row.phone='+33639980005';
    if(fail==='optout')f.opts.row={error:'phone'};
    if(fail==='expired')f.opts.row={error:'expired'};
    if(fail==='line')f.opts.member='other';
    if(fail==='hook')f.opts.route={...route,hook:'https://hook.eu1.make.com.other.invalid/'+fake};
    if(fail==='bind')f.opts.bindFail=true;
    const result=await f.send(snapshot,fail==='tampered'?{message:'substitution'}:{});
    assert.equal(result.status,'blocked',fail);
    assert.equal(f.sends.length,0);
    if(fail!=='bind')assert.equal(f.writes.length,0);
  }
});

test('timeout, rejection and throttling never trigger a second request or a false receipt',async()=>{
  for (const config of [{timeout:true},{code:429},{code:403},{code:500}]){
    const f=mock(config);const {snapshot}=await f.preview();
    assert.deepEqual(await f.send(snapshot),{status:'unknown'});
    assert.deepEqual(await f.status(),{status:'unknown'});
    assert.equal(f.sends.length,1);
  }
});
