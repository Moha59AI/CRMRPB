import test from 'node:test'
import assert from 'node:assert/strict'
import { publicApi, toEvent } from '../supabase/functions/_shared/onoff.mjs'

// Fictional French mobile numbers, including an unrelated company line.
const line = '33639980001'
const otherLine = '33639980002'
const phone = '0639980011'
const started = '2026-12-10T09:05:06Z'
const iso = '2026-12-10T09:05:06.000Z'

const sms = {
  eventName: 'SMS',
  id: 'example-001',
  onoffUserNumber: line,
  externalNumber: '+33 6 39 98 00 11',
  date: '2026-12-10T10:05:06+01:00',
  smsDirection: 'RECEIVED',
  body: 'Rendez-vous confirmé à 14 h.',
}

const call = {
  eventName: 'CDR',
  id: 'example-001',
  onoffUserNumber: line,
  externalNumber: '33639980011',
  callDirection: 'INBOUND',
  callStarted: started,
  callEnded: '2026-12-10T09:05:48Z',
  callDuration: 42,
  callStatus: 'ANSWERED',
}

const apiCall = {
  id: call.id,
  numberIdRef: line,
  externalPhoneNumber: phone,
  direction: 'inbound',
  startedDate: started,
  endedDate: call.callEnded,
  duration: 42,
  status: 'ANSWER',
}

const apiSms = {
  id: sms.id,
  smsSent: false,
  memberIdRef: 'example-member',
  numberIdRef: line,
  threadIdRef: 'example-thread',
  externalNumber: '+33639980011',
  body: sms.body,
  date: '2026-12-10T09:05:06',
}

test('SMS history matches both webhook directions, including timestamps and keys', () => {
  for (const smsSent of [false, true]) {
    const history = toEvent({ ...apiSms, smsSent }, line, 'messages')
    const live = toEvent({ ...sms, smsDirection: smsSent ? 'SENT' : 'RECEIVED' }, line)
    assert.deepEqual(history, live)
  }
  assert.throws(() => toEvent({ ...apiSms, smsSent: 'false' }, line, 'messages'))
  assert.equal(toEvent({ ...apiSms, numberIdRef: otherLine }, line, 'messages'), null)
})

test('confidential codes are masked in both ingestion paths', () => {
  const body = 'Votre code de vérification est 123456'
  for (const event of [toEvent({ ...sms, body }, line), toEvent({ ...apiSms, body }, line, 'messages')]) {
    assert.doesNotMatch(JSON.stringify(event), /123456/)
    assert.match(event.content, /masqué/)
  }
})

test('masked numbers are never converted into a CRM customer number', () => {
  const event = toEvent({ ...call, externalNumber: 'anonymous' }, line)
  assert.equal(event.phone, null)
  assert.match(event.subject, /masqué/)
})

test('incoming SMS keeps the customer number, message text and UTC instant', () => {
  const event = toEvent(sms, line)
  assert.equal(event.line, line)
  assert.equal(event.external_id, 'sms:example-001')
  assert.equal(event.type, 'sms_inbound')
  assert.equal(event.direction, 'inbound')
  assert.equal(event.status, 'received')
  assert.equal(event.phone, phone)
  assert.equal(event.created_at, iso)
  assert.equal(event.content, sms.body)
})

test('sent SMS uses the external party, even with national formatting', () => {
  const event = toEvent({
    ...sms, smsDirection: 'SENT', externalNumber: '06 39 98 00 11',
  }, line, 'webhook')
  assert.equal(event.type, 'sms_outbound')
  assert.equal(event.direction, 'outbound')
  assert.equal(event.status, 'sent')
  assert.equal(event.phone, phone)
})

test('call history and webhook produce the same key without colliding with an SMS', () => {
  const live = toEvent(call, line)
  const history = toEvent(apiCall, line, 'calls')
  for (const event of [live, history]) {
    assert.equal(event.external_id, 'call:example-001')
    assert.equal(event.type, 'call_inbound')
    assert.equal(event.direction, 'inbound')
    assert.equal(event.status, 'answered')
    assert.equal(event.phone, phone)
    assert.equal(event.created_at, iso)
    assert.equal(event.duration_seconds, 42)
  }
  assert.notEqual(live.external_id, toEvent(sms, line).external_id)
})

test('a missed inbound call is distinct from an answered outbound call', () => {
  const missed = toEvent({ ...call, callDuration: 0, callStatus: 'MISSED_CALL' }, line)
  assert.equal(missed.type, 'call_missed')
  assert.equal(missed.direction, 'inbound')
  assert.equal(missed.status, 'missed')
  const outbound = toEvent({ ...call, callDirection: 'OUTBOUND' }, line)
  assert.equal(outbound.type, 'call_outbound')
  assert.equal(outbound.direction, 'outbound')
  assert.equal(outbound.phone, phone)
})

test('recording shares the call key, voicemail has its own, neither exposes media URLs', () => {
  const recording = toEvent({
    ...call, eventName: 'RECORDING',
    callRecordingUrl: 'https://media.example.invalid/recording',
  }, line)
  const voicemail = toEvent({
    ...call, eventName: 'VM', callStatus: 'VMS',
    callDuration: undefined, voicemailDuration: 17,
    voicemailUrl: 'https://media.example.invalid/voicemail',
  }, line)
  assert.equal(recording.external_id, toEvent(call, line).external_id)
  assert.equal(voicemail.external_id, 'voicemail:example-001')
  assert.equal(voicemail.type, 'voicemail')
  assert.equal(voicemail.duration_seconds, 17)
  assert.doesNotMatch(JSON.stringify([recording, voicemail]), /media\.example\.invalid/)
})

test('dummy events, call starts and unrelated lines never create communications', () => {
  assert.equal(toEvent({ ...sms, test: true }, line), null)
  assert.equal(toEvent({ ...call, eventName: 'CALL_START', onoffNumber: line }, line), null)
  assert.equal(toEvent({ ...sms, onoffUserNumber: otherLine }, line), null)
  assert.equal(toEvent({ ...call, onoffUserNumber: otherLine }, line), null)
  assert.equal(toEvent({ ...apiCall, numberIdRef: otherLine }, line, 'calls'), null)
})

test('malformed events for the configured line fail instead of fabricating data', () => {
  for (const invalid of [
    { ...sms, id: '' },
    { ...sms, smsDirection: 'UNKNOWN' },
    { ...sms, date: 'invalid-date' },
    { ...call, id: undefined },
    { ...call, callDirection: 'UNKNOWN' },
    { ...call, callStarted: 'invalid-date' },
  ]) {
    assert.throws(() => toEvent(invalid, line))
  }
})

test('history follows opaque cursors and restricts results to the line, member and last day', async () => {
  const key = 'example-key'
  const pages = [
    { id: line, userIdRef: apiSms.memberIdRef },
    { callLogs: [apiCall], nextOffset: 'cursor+1/2' },
    { callLogs: [{ ...apiCall, numberIdRef: otherLine }] },
    { messagesLogs: [
      apiSms,
      { ...apiSms, memberIdRef: 'different-member' },
      { ...apiSms, date: '2026-12-09T08:00:00Z' },
      { ...apiSms, date: '2026-12-10T16:00:00Z' },
    ] },
  ]
  const requests = []
  const api = publicApi(key, async (url, options) => {
    assert.equal(url.origin, 'https://public-apigateway.onoffapp.net')
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'error')
    assert.equal(new Headers(options.headers).get('x-api-key'), key)
    assert.equal(url.href.includes(key), false)
    requests.push(url)
    return Response.json(pages.shift())
  }, async () => {})
  const events = await api.history(line, Date.parse('2026-12-10T12:00:00Z'))
  assert.deepEqual(events.map(e => e.external_id).sort(), ['call:example-001', 'sms:example-001'])
  assert.deepEqual(requests.map(r => r.pathname), [
    '/api/v1/numbers/' + line, '/api/v1/calls', '/api/v1/calls', '/api/v1/messages',
  ])
  for (const url of requests.slice(1)) {
    assert.equal(url.searchParams.get('memberIdRef'), apiSms.memberIdRef)
    assert.equal(url.searchParams.get('numberIdRef'), line)
  }
  assert.equal(requests[2].searchParams.get('offset'), 'cursor+1/2')
  assert.equal(requests[3].searchParams.has('offset'), false)
})

test('history refuses a different line before reading the logs', async () => {
  let requests = 0
  const api = publicApi('example-key', async () => {
    requests++
    return Response.json({ id: otherLine, userIdRef: apiSms.memberIdRef })
  }, async () => {})
  await assert.rejects(api.history(line), /Line unavailable/)
  assert.equal(requests, 1)
})
