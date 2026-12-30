import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'

const source = readFileSync(new URL('../src/features/communications/onoff-detail.ts', import.meta.url), 'utf8')
const js = stripTypeScriptTypes(source)
const { communicationDetail, displayedDuration } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
const call = {
  provider: 'onoff', type: 'call_inbound', status: 'answered', duration_seconds: 93,
  user_id: 'agent', workspace_id: 'team',
}

test('la durée de sonnerie ne devient pas une conversation sur un appel sans réponse', () => {
  for (const [type, status] of [['call_missed', 'missed'], ['call_outbound', 'cancelled'], ['call_inbound', 'failed']]) {
    const row = { ...call, type, status, duration_seconds: 9 }
    assert.equal(displayedDuration(row), null)
    assert.doesNotMatch(communicationDetail(row), /9 s/)
  }
})

test('journal et fiches conservent les conversations et les messages vocaux', () => {
  assert.equal(displayedDuration(call), 93)
  assert.match(communicationDetail(call), /Décroché · 1 min 33 s/)
  const vm = { ...call, type: 'voicemail', status: 'received', duration_seconds: 12 }
  assert.equal(displayedDuration(vm), 12)
  assert.match(communicationDetail(vm), /Reçu · 12 s/)
  assert.equal(displayedDuration({ ...call, provider: 'manual_call', status: 'pending' }), 93)
})

test('seul le profil du bon espace de travail identifie la ligne', () => {
  const agent = { id: 'agent', workspace_id: 'team', first_name: 'Agent', last_name: 'Test' }
  assert.match(communicationDetail(call, [agent]), /Agent Test/)
  assert.doesNotMatch(communicationDetail(call, [{ ...agent, workspace_id: 'other' }]), /Agent Test/)
})
