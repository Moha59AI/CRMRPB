import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { contactPhone, processContact, contactApi } from '../supabase/functions/_shared/onoff-contacts.mjs';

const line='33639980001',phone='+33639980011',member='member-fixture';
const job={id:'fixture',lease:'lease',installation:'install',line,phone,targetMember:member,targetEmail:'owner@example.invalid',firstName:'Alice',lastName:'Exemple',active:true,ageSeconds:0};
const noWait=async()=>{};
function setup({existing=[],postStatus=201,lookupError=false,wrongMember=false,changed=false,disabled=false,pageLoop=false,throwPost=false}={}){
  const calls=[],reserved=new Set(),finishes=[],created=[...existing];let checks=0;
  const io={
    key:async()=> 'valid-fixture-key',
    reserve:async(j,m,p)=>{const k=m+'|'+p;if(reserved.has(k))return false;reserved.add(k);return true;},
    finish:async(j,result,error,m,p,release,resolution)=>{if(release)reserved.delete(m+'|'+p);finishes.push({result,error,m,p,release,resolution});return true;}
  };
  const fetcher=async(target,opts)=>{
    const u=new URL(target),path=u.pathname;
    assert.equal(u.origin,'https://public-apigateway.onoffapp.net');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.headers['X-API-KEY'],'valid-fixture-key');
    calls.push({path,method:opts.method,query:Object.fromEntries(u.searchParams),body:opts.body?JSON.parse(opts.body):null});
    if(path.endsWith('/numbers/'+line))return Response.json({id:line,userIdRef:changed&&checks++?'other-member':member,disabled});
    if(path.includes('/members/'))return Response.json({id:path.split('/').at(-1),email:'owner@example.invalid'});
    assert.equal(path,'/api/v1/contacts');
    if(opts.method==='GET'){
      assert.ok(u.searchParams.get('memberIdRef'));
      if(lookupError)return Response.json({}, {status:503});
      return Response.json({memberIdRef:wrongMember?'other':u.searchParams.get('memberIdRef'),contacts:created,
        ...(pageLoop?{nextOffset:'same'}:{})});
    }
    const body=JSON.parse(opts.body);const item={id:'new-contact',...body};
    if(throwPost)throw new Error('timeout');
    if(postStatus===201)created.push(item);
    return Response.json(item,{status:postStatus});
  };
  return {calls,reserved,finishes,created,run:(j=job,cache)=>processContact(j,io,fetcher,noWait,cache),fetcher};
}
const posts=s=>s.calls.filter(c=>c.method==='POST');
test('E164 national, international and masked/invalid numbers',()=>{
  for(const n of ['06 39 98 00 11','+33 (0)6 39 98 00 11','0033639980011','33639980011'])assert.equal(contactPhone(n),phone);
  assert.equal(contactPhone('+32 470 00 00 00'),'+32470000000');
  for(const n of ['anonymous','06ABC39980011','12345','+3306399800111','++33','06 39'])assert.equal(contactPhone(n),null);
});
test('new lead creates only name and phone in verified member, second request by phone does not overwrite',async()=>{
  const s=setup();
  await s.run({...job,email:'do-not-export',note:'secret-note'});
  assert.equal(s.finishes[0].result,'done');
  assert.deepEqual(posts(s).map(c=>c.body),[{memberIdRef:member,firstName:'Alice',lastName:'Exemple',phoneNumbers:[{type:'mobile',phoneNumber:phone}]}]);
  await s.run({...job,id:'second-lead-meta-or-site',firstName:'New name'});
  assert.equal(posts(s).length,1);assert.equal(s.finishes[1].result,'done');
});
test('existing contact, even differently formatted, is not overwritten',async()=>{
  const s=setup({existing:[{id:'exists',firstName:'Existing',phoneNumbers:[{phoneNumber:'06 39 98 00 11'}]}]});
  await s.run();assert.equal(posts(s).length,0);assert.equal(s.finishes[0].result,'done');
});
test('lookup failure, mismatched member and non-terminating pagination fail closed',async()=>{
  for(const options of [{lookupError:true},{wrongMember:true},{pageLoop:true}]){
    const s=setup(options);await s.run();assert.equal(posts(s).length,0);assert.equal(s.finishes[0].result,'pending');
  }
});
test('line re-assignment or disabled number prevents transfer',async()=>{
  for(const options of [{changed:true},{disabled:true}]){
    const s=setup(options);await s.run();assert.equal(posts(s).length,0);assert.equal(s.finishes[0].result,'pending');
  }
});
test('invalid identity or archived lead never makes external requests',async()=>{
  for(const fixture of [{...job,phone:'invalid'},{...job,firstName:'',lastName:''},{...job,active:false}]){
    const s=setup();await s.run(fixture);assert.equal(s.calls.length,0);
  }
  const s=setup();await s.run({...job,phone:null,ageSeconds:86401});assert.equal(s.finishes[0].result,'review');
});
test('concurrent replay and ambiguous POST never produce a second POST; lookup-only reconciliation',async()=>{
  const s=setup({throwPost:true});
  await Promise.all([s.run(),s.run({...job,id:'other-lead'})]);assert.equal(posts(s).length,1);
  await s.run();assert.equal(posts(s).length,1);
  assert.equal(s.finishes.at(-1).error,'uncertain');
  s.created.push({id:'reconciled',phoneNumbers:[{phoneNumber:phone}]});
  await s.run();assert.equal(posts(s).length,1);assert.equal(s.finishes.at(-1).result,'done');
});
test('explicit 429 permits controlled retry; 5xx ambiguous does not',async()=>{
  for(const [status,total] of [[429,2],[500,1]]){
    const s=setup({postStatus:status});await s.run();await s.run();assert.equal(posts(s).length,total);
  }
});
test('search traverses pages and checks exact E164 match, not a partial hit',async()=>{
  let reads=0;
  const api=contactApi('valid-fixture-key',async(u,opts)=>{
    assert.equal(opts.method,'GET');reads++;
    return Response.json({memberIdRef:member,contacts:reads===1?
      [{id:'partial',phoneNumbers:[{phoneNumber:'+33639980012'}]}]:
      [{id:'exact',phoneNumbers:[{phoneNumber:'0033639980011'}]}],
      ...(reads===1?{nextOffset:'next-page'}:{})});
  },noWait);
  assert.equal(await api.lookup(member,phone),true);assert.equal(reads,2);
});
test('new insert only, production opt-in, service-only RPC, durable reservation, cron and no direct sync in lead transaction',async()=>{
  const sql=await readFile(new URL('../supabase/migrations/20261230180000_onoff_contact_sync.sql',import.meta.url),'utf8');
  assert.match(sql,/contact_sync_enabled boolean not null default false/);
  assert.match(sql,/after insert on public.leads/);assert.doesNotMatch(sql,/after update on public.leads/);
  assert.match(sql,/est_zone_test is false/);assert.match(sql,/coalesce\(p_source,''\) <> 'import'/);assert.match(sql,/left\(coalesce\(p_meta,''\),5\) <> 'demo_'/);
  assert.match(sql,/primary key\(installation_id,member_ref,phone\)/);
  assert.match(sql,/on conflict do nothing/);assert.match(sql,/for update of q skip locked/);
  assert.match(sql,/enable row level security/);assert.match(sql,/revoke all .* from public,anon,authenticated/);
  assert.match(sql,/cron.schedule\('onoff-contact-sync','\* \* \* \* \*'/);
  assert.doesNotMatch(sql,/update public.leads|insert into public.leads/);
});

test('historical jobs reuse a complete ephemeral inventory, deduplicate future/history and label outcome',async()=>{
  const s=setup({existing:[{id:'exists',phoneNumbers:[{phoneNumber:'06 39 98 00 11'}]}]});
  const cache=new Map();
  await s.run({...job,origin:'history'},cache);
  assert.equal(s.finishes.at(-1).resolution,'existing');
  await s.run({...job,origin:'history',phone:'+33639980012'},cache);
  assert.equal(s.finishes.at(-1).resolution,'created');
  await s.run({...job,origin:'history',phone:'+33639980012'},cache);
  assert.equal(s.finishes.at(-1).resolution,'existing');
  assert.equal(posts(s).length,1);
  assert.equal(s.calls.filter(c=>c.method==='GET'&&c.path.endsWith('/contacts')&&!c.query.search).length,1);
  await s.run({...job,phone:'+33639980012',origin:'future'},cache);
  assert.equal(posts(s).length,1);
});
test('historical incomplete inventory fails closed; preview returns counts and member, no contact PII',async()=>{
  const s=setup({pageLoop:true});await s.run({...job,origin:'history'},new Map());assert.equal(posts(s).length,0);
  const x=setup({existing:[{id:'exists',firstName:'PRIVATE CONTACT',phoneNumbers:[{phoneNumber:phone}]}]});
  const api=contactApi('valid-fixture-key',x.fetcher,noWait);
  const result=await api.preview(line);
  assert.deepEqual(result,{memberIdRef:member,memberName:'',contactsCount:1,uniquePhones:1,complete:true});
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE CONTACT|33639980011/);
  assert.equal(posts(x).length,0);
});

test('preview exact two authorized emails, absent or unassigned member stays unavailable, no writes',async()=>{
  const seen=[];
  const api=contactApi('valid-fixture-key',async(u,o)=>{
    assert.equal(o.method,'GET');seen.push(u.pathname);
    if(u.pathname.endsWith('/members'))return Response.json({members:[
      {id:'owner',email:'owner@example.invalid'},{id:'advisor',email:'advisor@example.invalid'},{id:'unrelated',email:'other@example.invalid'},
    ]});
    if(u.pathname.endsWith('/numbers'))return Response.json({numbers:u.searchParams.get('memberId')==='advisor'?[{phoneNumber:line}]:[]});
    if(u.pathname.endsWith('/numbers/'+line))return Response.json({id:line,userIdRef:'advisor'});
    if(u.pathname.endsWith('/members/advisor'))return Response.json({id:'advisor',email:'advisor@example.invalid',firstName:'Advisor'});
    if(u.pathname.endsWith('/contacts'))return Response.json({memberIdRef:'advisor',contacts:[]});
    throw Error('Unexpected request');
  },noWait);
  assert.deepEqual(await api.previewTargets(['owner@example.invalid','advisor@example.invalid'],line),[
    {email:'owner@example.invalid',memberIdRef:'owner',state:'unavailable'},
    {email:'advisor@example.invalid',memberIdRef:'advisor',memberName:'Advisor',line,contactsCount:0,uniquePhones:0,complete:true,state:'ready'},
  ]);
  assert.equal(seen.includes('/api/v1/members/unrelated'),false);
  assert.equal((await api.previewTargets(['missing@example.invalid'],line))[0].state,'missing');
  await assert.rejects(api.previewTargets(['a@x.invalid','b@x.invalid','c@x.invalid'],line));
});
test('explicit target member or email mismatch prevents provider POST',async()=>{
  for(const j of [{...job,targetMember:'other-member'},{...job,targetEmail:'wrong@example.invalid'}, {...job,targetMember:null}]){
    const s=setup();await s.run(j);assert.equal(posts(s).length,0);assert.equal(s.finishes[0].result,'pending');
  }
});
