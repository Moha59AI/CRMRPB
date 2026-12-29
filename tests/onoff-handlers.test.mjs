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

function setup(role='admin') {
  const writes = [];
  const fetcher = async (target, options) => {
    const url = new URL(target);
    const path = url.pathname;
    if (url.origin === 'https://public-apigateway.onoffapp.net') {
      assert.equal(options.method, 'GET');
      return options.headers['X-API-KEY'] === 'valid-demo-key'
        ? Response.json({ id: line, userIdRef: 'member' }) : Response.json({}, {status: 401});
    }
    assert.equal(url.origin, db);
    if (path === '/auth/v1/user') {
      return options.headers.Authorization === 'Bearer session'
        ? Response.json({ id: owner }) : Response.json({}, { status: 401 });
    }
    if (path === '/rest/v1/onoff_settings') return Response.json([{id, owner_id: owner, line, workspace_id: 'workspace'}]);
    if (path === '/rest/v1/profiles') return Response.json([{role}]);
    const body = JSON.parse(options.body);
    if (path === '/rest/v1/rpc/vault_read_secret') return Response.json(body.secret_name === 'onoff_webhook_' + id ? key : null);
    writes.push({ path, body });
    return Response.json(1);
  };
  const app = handlers(db, 'service-placeholder', fetcher);
  return {
    writes,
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
