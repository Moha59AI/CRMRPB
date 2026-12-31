import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { documentSmsMessage, documentSmsPhone } from '../src/features/client-documents/onoff-document-message.ts';
import { sentDocumentToken } from '../supabase/functions/_shared/onoff.mjs';

const token = 'A_0-'.repeat(6);
const url = 'https://crm.relaisparebrise.fr/d/' + token;
const items = [
  { required: true, label: 'Carte grise', status: 'uploaded' },
  { required: true, label: 'Attestation', status: 'rejected' },
  { required: false, label: 'Photo', status: 'requested' },
];

test('le numéro mobile est affiché sans autre destinataire ou instruction', () => {
  for (const raw of ['06 39 98 00 01', '0033 6 39 98 00 01', '+33 (0)6 39 98 00 01', '33639980001']) {
    assert.equal(documentSmsPhone(raw), '+33639980001');
  }
  for (const bad of [null, '', '123', '+33 3 12 34 56 78', '0639980001,0639980002', '0639980001?body=faux']) {
    assert.throws(() => documentSmsPhone(bad));
  }
});

test('les quatre appels préparent un seul lien compatible avec la confirmation Onoff', () => {
  for (const kind of ['request', 'link', 'reminder', 'followup']) {
    const message = documentSmsMessage(kind, 'Léa', url, items);
    assert.ok(message.startsWith('Bonjour Léa,'));
    assert.equal(sentDocumentToken({ eventName:'SMS', smsDirection:'SENT', body:message }), token);
    assert.equal(sentDocumentToken({ eventName:'SMS', smsDirection:'RECEIVED', body:message }), null);
    if (kind === 'reminder' || kind === 'followup') {
      assert.match(message, /attestation/);
      assert.doesNotMatch(message, /carte grise|photo/i);
    }
  }
});

test('ni URL tierce ni second lien dans le prénom', () => {
  assert.throws(() => documentSmsMessage('link', 'A', 'https://example.org/d/' + token, []));
  assert.throws(() => documentSmsMessage('link', 'A', url + '?tracking=1', []));
  assert.doesNotMatch(documentSmsMessage('link', 'https://example.org/', url, []), /example/);
});

test('aucune ouverture SMS native ni déclaration manuelle dans les actions Documents', async () => {
  for (const [file, end] of [['dossier/dossier-modal', 'const reporterRelance'], ['relances/relances-page', '// La liste transmise']]) {
    const src = await readFile(new URL('../src/features/' + file + '.tsx', import.meta.url), 'utf8');
    const actions = src.slice(src.indexOf('const demanderDocuments'), src.indexOf(end));
    assert.match(actions, /onoffDocuments.open/);
    assert.doesNotMatch(actions, /sms:|journaliser|documents_requested/);
  }
  const dialog = await readFile(new URL('../src/features/client-documents/onoff-document-dialog.tsx', import.meta.url), 'utf8');
  assert.match(dialog, /busy.current \|\| message/);
  assert.match(dialog, /documentSmsPhone\(lead.phone\) !== phone/);
  assert.match(dialog, /Date.parse\(latest.expires_at\) !== Date.parse\(existingLink.expires_at\)/);
  assert.doesNotMatch(dialog, /localStorage|sessionStorage|sms:|status: 'sent'/);
});

test('le clic sur la confirmation envoie une fois le dossier prévisualisé, sans texte fourni par le navigateur', async () => {
  const ui = await readFile(new URL('../src/features/client-documents/onoff-document-dialog.tsx', import.meta.url), 'utf8');
  const input = ui.slice(ui.indexOf('function requestFields'), ui.indexOf('function readPreview'));
  assert.match(input, /lead_id: target\.leadId, kind: target\.kind, phone: target\.phone/);
  assert.match(input, /request_id: target\.requestId \?\? null, link: target\.existingLink\?\.url \?\? null/);
  assert.doesNotMatch(input, /from:|message:|target\.name/);
  assert.match(ui, /action: 'preview', \.\.\.requestFields\(target\)/);
  assert.match(ui, /result\.to === phone/);
  assert.match(ui, /flow\.status === 'ready' && \([\s\S]*onClick=\{send\}[\s\S]*Envoyer avec Onoff/);
  const send = ui.slice(ui.indexOf('const send = async'), ui.indexOf('const attemptId = attempt.current'));
  assert.match(send, /busy\.current \|\| attempt\.current \|\| flow\.status !== 'ready' \|\| flow\.to !== phone/);
  assert.match(send, /attempt\.current = crypto\.randomUUID\(\)[\s\S]*await invokeOnoff/);
  assert.match(send, /action: 'send', \.\.\.requestFields\(target\), snapshot: flow\.snapshot, attempt_id: attempt\.current/);
  assert.doesNotMatch(send, /setTimeout|attempt\.current = null|prepare\(|renewClient|manual_sms|status: 'confirmed'/);
  assert.equal((ui.match(/action: 'send'/g) ?? []).length, 1);
});

test('la demande en attente vérifie uniquement la confirmation Onoff, sans second envoi ni bascule manuelle', async () => {
  const ui = await readFile(new URL('../src/features/client-documents/onoff-document-dialog.tsx', import.meta.url), 'utf8');
  assert.match(ui, /data\?\.status === 'submitted' \? 'submitted' : 'unknown'/);
  const polling = ui.slice(ui.indexOf('const attemptId = attempt.current'), ui.indexOf('const prepare = async'));
  assert.match(polling, /flow\.status !== 'submitted' \|\| !attemptId/);
  assert.match(polling, /action: 'status', attempt_id: attemptId/);
  assert.match(polling, /\+\+checks < 4/);
  assert.match(polling, /result\?\.status === 'confirmed'[\s\S]*setFlow\(\{ status: 'confirmed' \}\)/);
  assert.doesNotMatch(polling, /action: 'send'|prepare\(|requestFields|status: 'disabled'/);
  assert.match(ui, /Envoi non confirmé\. Vérifiez la conversation dans Onoff/);
  assert.match(ui, /Envoi automatique non configuré/);
  assert.match(ui, /flow\.status === 'disabled' && \(message \?/);
  assert.match(ui, /attempt\.current \|\| flow\.status !== 'disabled'/);
});
