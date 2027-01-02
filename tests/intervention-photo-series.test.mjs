import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
const read = p => readFile(new URL('../' + p, import.meta.url), 'utf8');
const { code } = await transform(await read('src/features/techniciens/photo-series-model.ts'), { loader: 'ts', format: 'esm' });
const { PHOTO_SERIES_MAX, eligibleSeriesFiles, photoFrameSize, uploadPhotoBatch } = await import('data:text/javascript,' + encodeURIComponent(code));
const file = (name = 'photo.jpg', size = 10, type = 'image/jpeg') => ({ name, size, type });

test('le cadrage conserve le format portrait/paysage et borne la résolution sans recadrer', () => {
  assert.deepEqual(photoFrameSize(4032, 3024), { width: 2400, height: 1800 });
  assert.deepEqual(photoFrameSize(3024, 4032), { width: 1800, height: 2400 });
  assert.deepEqual(photoFrameSize(1280, 720), { width: 1280, height: 720 });
  for (const n of [0, -1, NaN, Infinity]) assert.throws(() => photoFrameSize(n, 100));
});

test('la série accepte plusieurs photos et refuse explicitement fichiers invalides et surplus', () => {
  const full = Array.from({ length: PHOTO_SERIES_MAX }, (_, i) => file(String(i)));
  assert.equal(eligibleSeriesFiles(full, 0), full);
  assert.throws(() => eligibleSeriesFiles([file()], PHOTO_SERIES_MAX), /limitée/);
  assert.throws(() => eligibleSeriesFiles(full, 1), /limitée/);
  for (const bad of [file('a', 0), file('a', 25 * 1024 * 1024), file('a', 10, 'application/pdf')])
    assert.throws(() => eligibleSeriesFiles([file(), bad], 0), /24 Mo/);
});

test('les envois sont séquentiels, les échecs restent disponibles sans perdre les réussites', async () => {
  const files = [file('1'), file('2'), file('3'), file('4')];
  let active = 0, maximum = 0;
  const calls = [], progress = [];
  const result = await uploadPhotoBatch(files, async f => {
    active++; maximum = Math.max(active, maximum); calls.push(f);
    await Promise.resolve();
    active--;
    if (f === files[1] || f === files[3]) throw Error('Envoi non confirmé.');
  }, (done, total) => progress.push([done, total]));
  assert.equal(maximum, 1);
  assert.deepEqual(calls, files);
  assert.deepEqual(progress, [[1,4],[2,4],[3,4],[4,4]]);
  assert.deepEqual(result, { saved: 2, failed: [files[1], files[3]], errors: ['Envoi non confirmé.'] });
  const retried = [];
  assert.deepEqual(await uploadPhotoBatch(result.failed, async f => { retried.push(f); }), { saved: 2, failed: [], errors: [] });
  assert.deepEqual(retried, [files[1], files[3]]);
});

test('caméra continue, sans audio et sans envoi à chaque capture, avec fermeture du flux', async () => {
  const camera = await read('src/features/techniciens/photo-series.tsx');
  assert.match(camera, /navigator\.mediaDevices\.getUserMedia\(/);
  assert.match(camera, /audio: false/);
  assert.match(camera, /facingMode: \{ ideal: 'environment' \}/);
  assert.match(camera, /autoPlay muted playsInline/);
  assert.match(camera, /drawImage\(source, 0, 0, size.width, size.height\)/);
  assert.match(camera, /Terminer et indexer/);
  assert.match(camera, /sessionKind\.current = kind/);
  assert.match(camera, /onIndex\(batch\.map\(frame => frame.file\), sessionKind.current/);
  assert.match(camera, /getTracks\(\)\.forEach\(track => track.stop\(\)\)/);
  assert.match(camera, /visibilitychange/);
  assert.match(camera, /pagehide/);
  assert.match(camera, /releaseFrames\(captured.current\)/);
  assert.match(camera, /capture="environment"/);
  assert.match(camera, /accept="image\/\*" multiple/);
  const take = camera.split('async function takePhoto()')[1].split('function closeSeries()')[0];
  assert.doesNotMatch(take, /onIndex\(|uploadInterventionPhoto|uploadPilotPhoto/);
});

test('la fiche et le planning utilisent le même composant, kilométrage séparé et permissions inchangées', async () => {
  const view = await read('src/features/techniciens/photos-intervention.tsx');
  const pilot = await read('src/features/techniciens/techniciens-pilot-page.tsx');
  assert.match(view, /kind === 'kilometrage'[\s\S]*?<PhotoSeriesButton kind=\{kind\}/);
  assert.match(view, /uploadInterventionPhoto\(\{ appointmentId: appointment.id, expectedLeadId: appointment.lead_id, expectedCaseId: appointment.case_id, actor, kind, file \}\)/);
  assert.match(view, /if \(lock.current \|\| !canUpload\)/);
  assert.match(view, /queryClient.invalidateQueries\(\{ queryKey: photoKey\(appointment.id\) \}\)/);
  assert.match(pilot, /<PhotoSeriesButton kind=\{kind\}/);
  assert.match(pilot, /result.saved>0&&kind==='avant'&&phase==='en_route'/);
  assert.match(pilot, /uploadPilotPhoto\(\{workspaceId,appointmentId:id,actorId,kind,file\}\)/);
});

test('la caméra native reste directement accessible avant/après, même sans permission caméra web', async () => {
  const view = await read('src/features/techniciens/photos-intervention.tsx');
  const pilot = await read('src/features/techniciens/techniciens-pilot-page.tsx');
  const camera = await read('src/features/techniciens/photo-series.tsx');
  assert.match(view, /<input ref=\{camera\} type="file" accept="image\/\*" capture="environment"/);
  assert.match(view, /onClick=\{\(\) => camera\.current\?\.click\(\)\}/);
  assert.match(view, /kind !== 'kilometrage' && <PhotoSeriesButton/);
  assert.match(pilot, /<input ref=\{cameraInput\} type="file" accept="image\/\*" capture="environment"/);
  assert.match(pilot, /nativeKind\.current=kind;cameraInput\.current\?\.click\(\)/);
  assert.match(pilot, /<input ref=\{galleryInput\} type="file" accept="image\/\*" multiple/);
  assert.match(pilot, /ajouter\(\[file\],nativeKind\.current\)/);
  const open = camera.split('function openSeries()')[1].split('async function indexSeries()')[0];
  assert.doesNotMatch(open, /startCamera\(\)/);
  assert.match(camera, /onClick=\{\(\) => void startCamera\(\)\}/);
  assert.match(camera, /autoPlay muted playsInline/);
  assert.doesNotMatch(camera, /cameraState !== 'live' \? 'hidden'/);
});
