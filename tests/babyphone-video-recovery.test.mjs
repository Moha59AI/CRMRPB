import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const src=await readFile(new URL('../src/features/babyphone/index.tsx',import.meta.url),'utf8');
test('la reprise de l’image conserve le flux et ne redemande pas la caméra',()=>{
 const preview=src.split('function playPreview(')[1].split('useEffect(()=>{if(!videoRecovery.current)playPreview')[0];
 assert.match(preview,/if\(v\.srcObject!==s\)v\.srcObject=s/);
 assert.match(preview,/v\.playsInline=true/);
 assert.match(preview,/if\(baby\)v\.muted=true/);
 assert.match(preview,/v\.play\(\)/);
 assert.match(preview,/liveVideo\(\)&&v.videoWidth>0/);
 assert.doesNotMatch(preview,/getUserMedia|request\(|stop\(/);
 assert.match(src,/Réactiver l’image/);
});
test('la reprise caméra est volontaire et locale, ne coupe pas le microphone ni ne recrée la session',()=>{
 const retry=src.split('async function restartVideo()')[1].split('function cleanup(')[0];
 assert.match(retry,/role!=="baby"\|\|!camera\|\|busy\|\|videoRecovery.current/);
 assert.match(retry,/oldTracks=previous.getVideoTracks\(\)/);
 assert.ok(retry.indexOf('oldTracks.forEach(t=>t.stop())')<retry.indexOf('getUserMedia('));
 assert.match(retry,/getUserMedia\(\{audio:false,video:/);
 assert.match(retry,/new MediaStream\(\[\.\.\.previous.getAudioTracks\(\),track\]\)/);
 assert.match(retry,/sender.replaceTrack\(track\)/);
 assert.match(retry,/if\(g!==alive.current\)\{fresh.getTracks\(\).forEach\(t=>t.stop\(\)\);return\}/);
 assert.doesNotMatch(retry,/request\(|previous.getTracks\(\).*stop\(/);
 assert.match(src,/if\(baby&&mediaOk&&j.peerOnline&&\(j.restart\|\|retry.current\)\)/);
 assert.match(src,/isBaby&&<button[^>]+onClick=\{\(\)=>void restartVideo\(\)\}/);
});
