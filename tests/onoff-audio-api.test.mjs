import test from 'node:test'
import assert from 'node:assert/strict'
import { mediaUrl, verifyLog } from '../supabase/functions/_shared/onoff-recordings.mjs'

const call = {
  call_id: 'a0000000-0000-4000-8000-000000000001',
  phone: '+33639980011',
  line: '33700000001',
  started_at: '2026-12-10T09:05:06.000Z',
  direction: 'outbound',
}
const log = {
  id: call.call_id,
  externalNumber: '33639980011',
  numberIdRef: call.line,
  startedDate: '2026-12-10T09:05:06Z',
  direction: 'outbound',
  status: 'ANSWER',
  callRecordingId: 'b0000000-0000-4000-8000-000000000002',
}

test('un appel décroché concordant est vérifié dans les deux sens', () => {
  for (const direction of ['outbound', 'inbound']) {
    assert.equal(verifyLog({ ...log, direction }, { ...call, direction }), 'verified')
  }
})

test('une divergence sur le client, la ligne, l’identifiant, le sens ou le statut bloque l’écoute', () => {
  for (const patch of [
    { externalNumber: '33639980012' },
    { numberIdRef: '33700000002' },
    { id: 'a0000000-0000-4000-8000-000000000003' },
    { direction: 'inbound' },
    { status: 'NOANSWER' },
  ]) {
    const result = verifyLog({ ...log, ...patch }, call)
    assert.equal(typeof result, 'string')
    assert.notEqual(result, 'verified', Object.keys(patch)[0])
  }
})

test('le début d’appel tolère au maximum cinq secondes d’écart dans les deux sens', () => {
  for (const seconds of [-6, -5, 5, 6]) {
    const startedDate = new Date(Date.parse(call.started_at) + seconds * 1000).toISOString()
    const result = verifyLog({ ...log, startedDate }, call)
    assert.equal(result === 'verified', Math.abs(seconds) <= 5, `écart de ${seconds} s`)
  }
  assert.notEqual(verifyLog({ ...log, startedDate: 'invalide' }, call), 'verified')
})

test('le lien HTTPS d’un bucket S3 régional conserve le chemin et la signature', () => {
  const url = 'https://calls-example.s3.eu-west-3.amazonaws.com/recordings/test%20call.mp4?X-Amz-Signature=example&X-Amz-Expires=60'
  assert.equal(mediaUrl(url), url)
})

test('les hôtes trompeurs, identifiants, ports inhabituels et protocoles non HTTPS sont refusés', () => {
  const host = 'calls-example.s3.eu-west-3.amazonaws.com'
  for (const url of [
    `https://${host}.example.invalid/call.mp4`,
    `https://${host}@example.invalid/call.mp4`,
    `https://user:pass@${host}/call.mp4`,
    `https://${host}:8443/call.mp4`,
    `http://${host}/call.mp4`,
    `ftp://${host}/call.mp4`,
    'https://calls-example.example.invalid/call.mp4',
    'invalide',
  ]) assert.equal(mediaUrl(url), null, url)
})
