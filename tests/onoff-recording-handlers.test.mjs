import test from 'node:test';
import assert from 'node:assert/strict';
import { playbackHandler, syncHandler } from '../supabase/functions/_shared/onoff-recordings.mjs';

const db = 'https://database.invalid';
const install = '10000000-0000-4000-8000-000000000001';
const id = '20000000-0000-4000-8000-000000000002';
const actor = '30000000-0000-4000-8000-000000000003';
const job = {id,installation:install,call_id:'abc-123',lease:actor,phone:'+33600000001',line:'33700000001',started_at:'2026-01-03T11:00:00Z',direction:'outbound'};
const media = 'https://example.s3.eu-west-1.amazonaws.com/private.mp4?signature=temporary';
const request = (body={communication_id:id}) => new Request(db,{
  method:'POST',headers:{Authorization:'Bearer session'},body:JSON.stringify(body),
});
test('lecture bloquée avant tout appel à Onoff pour une session sans droit ou une requête falsifiée',async()=>{
  const seen = [];
  const play = playbackHandler(db,'service',async url=>{
    seen.push(url);
    return Response.json(url.endsWith('/user') ? {id:actor} : null);
  });
  assert.equal((await play(request({communication_id:id,call_id:'injected'}))).status,400);
  assert.equal((await play(request())).status,403);
  assert.deepEqual(seen,[db+'/auth/v1/user',db+'/rest/v1/rpc/onoff_recording_access']);
});
test('lecture autorisée, sans fuite de signature ni de clé vers le navigateur ou le stockage',async()=>{
  const play = playbackHandler(db,'service',async(url,options)=>{
    if (url.endsWith('/user')) {
      assert.equal(options.headers.Authorization,'Bearer session');
      return Response.json({id:actor});
    }
    if (url.endsWith('/onoff_recording_access')) {
      assert.deepEqual(JSON.parse(options.body),{p_actor:actor,p_id:id});
      return Response.json(job);
    }
    if (url.endsWith('/vault_read_secret')) return Response.json('fake-key');
    if (url.endsWith('/abc-123/recording')) {
      assert.deepEqual(options.headers,{'X-API-KEY':'fake-key',Accept:'application/json'});
      return Response.json({url:media});
    }
    assert.equal(url,media);
    assert.deepEqual(options.headers,{});
    assert.equal(options.redirect,'error');
    return new Response(new Uint8Array([0,5,7]),{headers:{'Content-Type':'video/mp4'}});
  });
  const result = await play(request());
  assert.equal(result.headers.get('x-audio-type'),'audio/mp4');
  assert.match(result.headers.get('cache-control'),/no-store/);
  assert.doesNotMatch(JSON.stringify([...result.headers]),/signature|fake-key/);
  assert.deepEqual([...new Uint8Array(await result.arrayBuffer())],[0,5,7]);
});
test('le traitement planifié refuse un ticket absent ou déjà utilisé',async()=>{
  const sync = syncHandler(db,'service',async url=>{
    assert.equal(url,db+'/rest/v1/rpc/onoff_recording_claim');
    return Response.json(null);
  });
  assert.equal((await sync(request())).status,403);
  const input=request();
  input.headers.set('x-recording-ticket','f'.repeat(64));
  assert.equal((await sync(input)).status,403);
});
test('la synchronisation contrôle le journal puis vérifie la disponibilité sans copier le fichier',async()=>{
  let finished;
  const sync = syncHandler(db,'service',async (url,options)=>{
    if (url.endsWith('/onoff_recording_claim')) return Response.json([job]);
    if (url.endsWith('/vault_read_secret')) return Response.json('fake-key');
    if (url.endsWith('/logs')) return Response.json({
      id:job.call_id,numberIdRef:job.line,externalNumber:job.phone,startedDate:job.started_at,
      direction:'OUTBOUND',status:'ANSWER',
    });
    if (url.endsWith('/recording')) return Response.json({url:media});
    if (url===media) {
      assert.deepEqual(options.headers,{Range:'bytes=0-31'});
      return new Response(new Uint8Array(32),{status:206,headers:{'Content-Type':'audio/mp4'}});
    }
    assert.equal(url,db+'/rest/v1/rpc/onoff_recording_finish');
    finished=JSON.parse(options.body);
    return Response.json(true);
  },async()=>{});
  const input=request();
  input.headers.set('x-recording-ticket','a'.repeat(64));
  assert.equal((await sync(input)).status,200);
  assert.deepEqual(finished,{p_id:id,p_lease:job.lease,p_reason:'ready'});
});
