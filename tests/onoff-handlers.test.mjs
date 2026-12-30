import assert from 'node:assert/strict';
import test from 'node:test';
import { handlers } from '../supabase/functions/_shared/onoff-handlers.mjs';

const db = 'https://project.invalid';
const id = '12340000-0000-4000-8000-000000000022';
const owner = '12340000-0000-4000-8000-000000000011';
const line = '33639980001';
const key = 'b'.repeat(64);
const hook = db + '/functions/v1/onoff-webhook?integration=' + id;
const text = { eventName: 'SMS', onoffUserNumber: line, id: 'test-log', date: '2026-12-10T08:13:00Z',
  externalNumber: '33639980002', body: 'Test', smsDirection: 'RECEIVED' };

function setup(role='admin', staff=false) {
  const reads = [];
  const writes = [];
  const fetcher = async (target, options) => {
    const url = new URL(target);
    const path = url.pathname;
    if (url.origin === 'https://public-apigateway.onoffapp.net') {
      assert.equal(options.method, 'GET');
      reads.push(path);
      if (staff && path.endsWith('/calls')) {
        assert.equal(url.searchParams.get('numberIdRef'), staffNumber);
        const row = {id:staffEvent.id, numberIdRef:staffNumber, memberIdRef:'member', direction:'outbound',
          status:'ANSWER', duration:193, externalPhoneNumber:staffEvent.externalNumber, startedDate:staffEvent.callStarted};
        return Response.json({callLogs:[row,{...row, id:'before', startedDate:new Date(Date.now()-7200000).toISOString()}]});
      }
      return options.headers['X-API-KEY'] === 'valid-demo-key'
        ? Response.json({ id: staff ? staffNumber : line, userIdRef: 'member' }) : Response.json({}, {status: 401});
    }
    assert.equal(url.origin, db);
    if (path === '/auth/v1/user') {
      return options.headers.Authorization === 'Bearer session'
        ? Response.json({ id: owner }) : Response.json({}, { status: 401 });
    }
    if (path === '/rest/v1/onoff_settings') return Response.json([{id, owner_id: owner, line, workspace_id: 'workspace',
      onoff_call_lines:staff ? [{line:staffNumber,starts_at:new Date(Date.now()-3600000).toISOString()}] : []}]);
    if (path === '/rest/v1/profiles') return Response.json([{role}]);
    const body = JSON.parse(options.body);
    if (path === '/rest/v1/rpc/vault_read_secret') return Response.json(body.secret_name === 'onoff_webhook_' + id ? key : staff ? 'valid-demo-key' : null);
    writes.push({ path, body });
    return Response.json(1);
  };
  const app = handlers(db, 'service-placeholder', fetcher);
  return {
    writes, reads,
    webhook: (event, token=key) => app.webhook(new Request(hook, {
      method:'POST', headers:{ 'X-API-KEY': token }, body: JSON.stringify(event),
    })),
    admin: (body, token='session', origin='https://crm.relaisparebrise.fr') => app.admin(new Request(db, {
      method:'POST', headers:{Authorization:'Bearer ' + token, origin}, body: JSON.stringify(body),
    })),
  };
}

test('invalid keys, oversized bodies, test notifications and unrelated lines never write', async () => {
  const { webhook, writes } = setup();
  assert.equal((await webhook(text, 'a'.repeat(64))).status, 401);
  assert.equal((await webhook({ ...text, body: 'x'.repeat(65537) })).status, 400);
  assert.equal((await webhook({ ...text, isTest:true })).status, 200);
  assert.equal((await webhook({ ...text, onoffUserNumber:'33639980003' })).status, 200);
  assert.deepEqual(writes, []);
});

test('authenticated webhook persists only the selected installation and normalized history', async () => {
  const { webhook, writes } = setup();
  const response = await webhook({...text, workspace_id:'forged', onoffUserEmail:'omitted@example.invalid'});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {});
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, '/rest/v1/rpc/onoff_ingest');
  assert.equal(writes[0].body.p_installation, id);
  assert.equal(writes[0].body.p_events[0].external_id, 'sms:test-log');
  assert.doesNotMatch(JSON.stringify(writes), /forged|omitted/);
});

test('invalid sessions, other origins and non-admin profiles cannot retrieve secrets', async () => {
  const request = {action:'reveal',role:'admin',owner_id:owner};
  assert.equal((await setup().admin(request,'forged')).status, 401);
  assert.equal((await setup().admin(request,'session','https://other.invalid')).status, 403);
  assert.equal((await setup('advisor').admin(request)).status, 403);
});

test('status never returns a secret and reveal exposes only the webhook key to the owner', async () => {
  const {admin} = setup();
  const status = await admin({action:'status'});
  assert.equal(status.headers.get('cache-control'),'no-store');
  const data = await status.json();
  assert.equal(data.webhookUrl,hook);
  assert.equal(data.webhookReady,true);
  assert.equal(data.apiReady,false);
  assert.ok(!JSON.stringify(data).includes(key));
  assert.deepEqual(await (await admin({action:'reveal'})).json(),{webhookKey:key});
});

test('an unverified API key never replaces the current key', async () => {
  const {admin,writes} = setup();
  assert.equal((await admin({action:'save_api',apiKey:'wrong-demo-key'})).status,422);
  assert.equal((await admin({action:'sync'})).status,409);
  assert.deepEqual(writes,[]);
  const save = await admin({action:'save_api',apiKey:'valid-demo-key',line:'33639980099'});
  assert.deepEqual(await save.json(),{apiReady:true});
  assert.equal(writes.length,1);
  assert.equal(writes[0].body.secret_name,'onoff_api_' + id);
});

const staffNumber = '33639980002';
const staffEvent = {
  eventName: 'CDR', id: 'test-call', callDirection: 'OUTBOUND', callStatus: 'ANSWERED',
  callDuration: 193, callStarted: new Date(Date.now() - 600000).toISOString(),
  onoffUserNumber: '+33 6 39 98 00 02', externalNumber: '33639980011',
};

test('a staff assignment only allows that line’s calls since assignment, never its SMS', async () => {
  const {webhook, writes} = setup('admin', true);
  for (const raw of [
    {...text, onoffUserNumber:staffNumber},
    {...staffEvent, callStarted:'2024-01-01T00:00:00Z'},
    {...staffEvent, onoffUserNumber:'33639980003'},
  ]) assert.equal((await webhook(raw)).status,200);
  assert.equal(writes.length,0);
  assert.equal((await webhook(staffEvent)).status,200);
  assert.equal(writes.length,1);
  assert.equal(writes[0].body.p_events[0].line,staffNumber);
  assert.equal(writes[0].body.p_events[0].duration_seconds,193);
  assert.equal(writes[0].body.p_events[0].external_id,'call:test-call');
  assert.equal((await webhook(text)).status,200);
  assert.equal(writes[1].body.p_events[0].line,line);
});

test('team backfill uses only the authorized line and calls API, with replay-safe ids', async () => {
  const {admin,writes,reads} = setup('admin', true);
  const cmd = {action:'sync_calls',number:'0639980002'};
  assert.equal((await setup('advisor', true).admin(cmd)).status,403);
  assert.equal((await admin({...cmd,number:'0639980003'})).status,403);
  assert.equal((await admin({...cmd,number:'0639980001'})).status,403);
  assert.equal(reads.length,0);
  const status=await (await admin({action:'status'})).json();
  assert.equal(status.callLines[0].number,cmd.number);
  assert.equal((await admin(cmd)).status,200);
  assert.deepEqual(reads,['/api/v1/numbers/'+staffNumber,'/api/v1/calls']);
  assert.equal(writes.length,1);
  assert.equal(writes[0].body.p_events.length,1);
  assert.equal(writes[0].body.p_events[0].external_id,'call:test-call');
  assert.equal(writes[0].body.p_events[0].line,staffNumber);
  assert.equal(writes[0].body.p_source,'api');
});

test('older CRM clients can recover team calls while the original number is unassigned', async () => {
  const {admin,writes,reads} = setup('admin', true);
  assert.equal((await admin({action:'sync'})).status,200);
  assert.deepEqual(reads,['/api/v1/numbers/'+staffNumber,'/api/v1/calls']);
  assert.equal(writes.length,1);
  assert.equal(writes[0].body.p_events[0].line,staffNumber);
  assert.equal((await setup('advisor', true).admin({action:'sync'})).status,403);
  assert.equal((await setup().admin({action:'sync_primary'})).status,409);
});

test('contact preview is owner-only and returns only verified target aggregates',async()=>{
  const requests=[];
  const fetcher=async(target,options)=>{
    const u=new URL(target),path=u.pathname;
    if(u.origin===db){
      if(path==='/auth/v1/user')return Response.json({id:owner});
      if(path==='/rest/v1/onoff_settings')return Response.json([{id,owner_id:owner,line,workspace_id:'workspace'}]);
      if(path==='/rest/v1/profiles')return Response.json([{role:options.headers.Authorization==='Bearer service-placeholder'?'admin':'advisor'}]);
      if(path==='/rest/v1/rpc/vault_read_secret')return Response.json('valid-demo-key');
      throw Error('Unexpected database write');
    }
    assert.equal(options.method,'GET');requests.push(path);
    if(path==='/api/v1/members')return Response.json({members:[{id:'owner-fixture',email:'owner@example.invalid'}]});
    if(path==='/api/v1/numbers')return Response.json({numbers:[]});
    throw Error('Unexpected external request');
  };
  const app=handlers(db,'service-placeholder',fetcher);
  const response=await app.admin(new Request(db,{method:'POST',headers:{Authorization:'Bearer session'},body:JSON.stringify({action:'contact_preview',emails:['owner@example.invalid','advisor@example.invalid']})}));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{targets:[
    {email:'owner@example.invalid',memberIdRef:'owner-fixture',state:'unavailable'},
    {email:'advisor@example.invalid',state:'missing'},
  ]});
  assert.deepEqual(requests,['/api/v1/members','/api/v1/numbers']);
  assert.equal((await setup('advisor').admin({action:'contact_preview',emails:['owner@example.invalid']})).status,403);
});
