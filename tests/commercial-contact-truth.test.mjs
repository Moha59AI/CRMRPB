import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
const read = p => readFile(new URL('../' + p, import.meta.url), 'utf8');

test('un SMS natif est compté comme envoyé déclaré, sans preuve de livraison', async () => {
  const service = await read('src/services/activity-service.ts');
  const preparation = service.slice(service.indexOf('export async function journaliserPreparationContact'), service.indexOf('export async function fetchActivities'));
  const sms = preparation.slice(preparation.indexOf("if (params.type === 'sms_outbound')"), preparation.indexOf('if (!params.leadId && !params.contactId) return;'));
  const other = preparation.slice(preparation.indexOf('if (!params.leadId && !params.contactId) return;'));
  assert.match(sms, /await createCommunication\(/);
  assert.match(sms, /status: 'sent'/);
  assert.match(sms, /'manual_sms'/);
  assert.doesNotMatch(sms, /status: 'delivered'|delivered_at|external_id|createNote/);
  assert.match(other, /await createNote\(/);
  assert.match(other, /appel non vérifié/);
  assert.match(other, /Email préparé — envoi non vérifié/);
  assert.doesNotMatch(other, /createCommunication|status: 'answered'/);
  assert.match(service, /provider: 'demo' \| 'manual_sms' = 'demo'/);
});
test('les entrées commerciales passent par la même journalisation', async () => {
  for (const p of ['src/services/relances-service.ts','src/features/dossier/dossier-modal.tsx','src/features/dossier/documents-client-panel.tsx','src/features/client/client-modal.tsx']) {
    const f = await read(p);
    assert.match(f, /journaliserPreparationContact\(/);
    assert.doesNotMatch(f, /createCommunication\(|status: ['"](?:sent|answered)['"]/);
  }
  const dossier = await read('src/features/dossier/dossier-modal.tsx');
  assert.match(dossier, /journaliser\('sms_outbound', 'SMS depuis la fiche'\)/);
  const client = await read('src/features/client/client-modal.tsx');
  assert.match(client, /contactId: client.id, type: 'sms_outbound'/);
});
test('le module SMS ouvre la messagerie et journalise le clic, avec le bon destinataire', async () => {
  const page = await read('src/features/communications/communications-page.tsx');
  const sms = page.slice(page.indexOf('function SmsDialog('), page.indexOf('function NoteDialog('));
  assert.match(sms, /parsed \? person\?\.phone : phone/);
  assert.match(sms, /journaliserPreparationContact\(/);
  assert.match(sms, /telephone: number/);
  assert.match(sms, /window\.location\.href = `sms:/);
  assert.match(sms, /SMS déclaré envoyé. Confirmez l’envoi dans votre messagerie/);
  assert.doesNotMatch(sms, /createCommunication\(|status: 'delivered'/);
});
test('un résultat déclaré ne se présélectionne pas et les anciennes traces sont non vérifiées', async () => {
  const page = await read('src/features/communications/communications-page.tsx');
  assert.match(page, /useState<'' \| 'answered' \| 'no_answer' \| 'voicemail'>\(''\)/);
  assert.match(page, /if \(!result\) throw new Error/);
  assert.match(page, /nonVerifie = comm\.provider === 'demo'/);
  assert.match(page, /nonVerifie \? 'Non vérifié'/);
  assert.match(page, /smsDeclare \? 'Envoyé \(déclaré\)'/);
  for (const p of ['src/features/dossier/dossier-contenu.tsx','src/features/client/client-modal.tsx','src/features/cases/cases-page.tsx']) {
    const f = await read(p);
    assert.match(f, /c\.provider === 'demo'/);
    assert.match(f, /non vérifié/i);
    assert.match(f, /manual_sms/);
    assert.match(f, /envoyé \(déclaré\)/i);
  }
});
