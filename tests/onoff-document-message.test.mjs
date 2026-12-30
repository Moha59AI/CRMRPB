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
