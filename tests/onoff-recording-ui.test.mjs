import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadOnoffRecording, recordingStatus } from '../src/features/communications/onoff-audio.ts';

const admin = { id: 'a', workspace_id: 'team', role: 'admin', dans_zone_test: false };
const call = {
  id: 'c', provider: 'onoff', type: 'call_inbound', status: 'answered',
  workspace_id: 'team', lead_id: 'lead', contact_id: null, onoff_recording_status: 'ready',
};
const visible = patch => recordingStatus({ ...call, ...patch }, admin, admin, false);

test('seuls les appels Onoff décrochés et rattachés à une fiche proposent une écoute', () => {
  assert.equal(visible({}), 'ready');
  assert.equal(visible({ type: 'call_outbound', lead_id: null, contact_id: 'client' }), 'ready');
  for (const patch of [
    { lead_id: null }, { provider: 'manual_call' }, { provider: 'demo' },
    { type: 'voicemail' }, { type: 'call_missed' }, { type: 'sms_inbound' },
    { status: 'missed' }, { status: 'failed' }, { status: 'pending' }, { status: 'cancelled' },
  ]) assert.equal(visible(patch), null);
  for (const status of ['pending', 'expired']) assert.equal(visible({ onoff_recording_status: status }), status);
  for (const status of [null, undefined, 'missing', 'unknown']) {
    assert.equal(visible({ onoff_recording_status: status }), null);
  }
});

test('ni écoute ni statut pour les autres profils, la simulation et les autres espaces', () => {
  for (const status of ['ready', 'pending', 'expired']) {
    const row = { ...call, onoff_recording_status: status };
    assert.equal(recordingStatus(row, admin, admin, true), null);
    for (const profile of [
      null, { ...admin, role: 'advisor' }, { ...admin, dans_zone_test: true },
      { ...admin, id: 'other' }, { ...admin, workspace_id: 'other' },
    ]) {
      assert.equal(recordingStatus(row, profile, admin, false), null);
      assert.equal(recordingStatus(row, admin, profile, false), null);
    }
    assert.equal(recordingStatus({ ...row, workspace_id: 'other' }, admin, admin, false), null);
  }
});

const load = (request, signal = new AbortController().signal) =>
  loadOnoffRecording('https://crm.invalid', 'public-key', 'session', call.id, signal, request);

test('la requête authentifiée transmet uniquement l’identifiant et peut être annulée', async () => {
  const { signal } = new AbortController();
  const result = await load(async (url, opts) => {
    assert.equal(url, 'https://crm.invalid/functions/v1/onoff-recording');
    assert.equal(opts.method, 'POST');
    assert.equal(opts.headers.Authorization, 'Bearer session');
    assert.equal(opts.headers.apikey, 'public-key');
    assert.deepEqual(JSON.parse(opts.body), { communication_id: 'c' });
    assert.equal(opts.signal, signal);
    assert.equal(opts.cache, 'no-store');
    assert.equal(opts.redirect, 'error');
    return Response.json({ status: 'pending' });
  }, signal);
  assert.equal(result, 'pending');
});

test('seul le binaire du serveur devient un Blob audio avec le bon type', async () => {
  for (const [mime, expected] of [['audio/mpeg', 'audio/mpeg'], ['', 'audio/mp4'], ['text/html', 'audio/mp4']]) {
    const headers = { 'Content-Type': 'application/octet-stream' };
    if (mime) headers['X-Audio-Type'] = mime;
    const blob = await load(async () => new Response('audio', { headers }));
    assert.equal(blob.type, expected);
    assert.equal(await blob.text(), 'audio');
  }
  for (const status of ['missing', 'pending', 'expired', 'unavailable', 'forbidden']) {
    assert.equal(await load(async () => Response.json({ status })), status);
  }
  assert.equal(await load(async () => new Response(null, { status: 403 })), 'forbidden');
  for (const response of [
    new Response(null, { status: 502 }), new Response('<html>'), Response.json({ status: 'ready' }),
    new Response(null, { headers: { 'Content-Type': 'application/octet-stream' } }),
  ]) assert.equal(await load(async () => response), 'unavailable');
});

test('les deux historiques utilisent le lecteur accessible, sans URL publique ni lecture automatique', () => {
  const read = path => readFileSync(new URL('../src/features/' + path, import.meta.url), 'utf8');
  for (const path of ['client/client-modal.tsx', 'dossier/dossier-contenu.tsx']) {
    const source = read(path);
    assert.match(source, /communication: c,/);
    assert.match(source, /<OnoffRecording communication=\{e\.communication\}/);
  }
  const player = read('communications/onoff-recording.tsx');
  assert.match(player, /Écouter l’appel/);
  assert.match(player, /onClick=\{open\}/);
  assert.match(player, /<audio\s+controls preload="none" src=\{state\.src\} aria-label=/);
  assert.match(player, /URL\.revokeObjectURL\(src\)/);
  assert.match(player, /useEffect\(\(\) => \(\) => request\.current\?\.abort\(\)/);
  assert.doesNotMatch(player + read('communications/onoff-audio.ts'), /recording_url|autoplay|localStorage/i);
});
