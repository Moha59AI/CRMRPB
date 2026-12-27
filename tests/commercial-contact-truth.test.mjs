import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
const read = p => readFile(new URL('../' + p, import.meta.url), 'utf8');

test('la préparation native ne devient ni communication ni date de contact', async () => {
  const service = await read('src/services/activity-service.ts');
  const preparation = service.slice(service.indexOf('export async function journaliserPreparationContact'), service.indexOf('export async function fetchActivities'));
  assert.match(preparation, /await createNote\(/);
  assert.match(preparation, /appel non vérifié/);
  assert.match(preparation, /envoi non vérifié/);
  assert.doesNotMatch(preparation, /createCommunication|\.from\('communications'\)|last_contacted_at\s*=/);
  assert.match(preparation, /if \(error \|\| !note\) throw/);
});
test('les trois entrées commerciales passent par la même préparation', async () => {
  for (const p of ['src/services/relances-service.ts','src/features/dossier/dossier-modal.tsx','src/features/dossier/documents-client-panel.tsx']) {
    const f = await read(p);
    assert.match(f, /journaliserPreparationContact\(/);
    assert.doesNotMatch(f, /createCommunication\(|status: ['"](?:sent|answered)['"]/);
  }
});
test('le module SMS ne simule plus un envoi et le destinataire sélectionné prévaut', async () => {
  const page = await read('src/features/communications/communications-page.tsx');
  const sms = page.slice(page.indexOf('function SmsDialog('), page.indexOf('function NoteDialog('));
  assert.match(sms, /parsed \? person\?\.phone : phone/);
  assert.match(sms, /journaliserPreparationContact\(/);
  assert.match(sms, /window\.location\.href = `sms:/);
  assert.match(sms, /Confirmez l’envoi dans votre messagerie/);
  assert.doesNotMatch(sms, /createCommunication\(|status: 'sent'|SMS envoyé/);
});
test('un résultat déclaré ne se présélectionne pas et les anciennes traces sont non vérifiées', async () => {
  const page = await read('src/features/communications/communications-page.tsx');
  assert.match(page, /useState<'' \| 'answered' \| 'no_answer' \| 'voicemail'>\(''\)/);
  assert.match(page, /if \(!result\) throw new Error/);
  assert.match(page, /nonVerifie = comm\.provider === 'demo'/);
  assert.match(page, /nonVerifie \? 'Non vérifié'/);
  for (const p of ['src/features/dossier/dossier-contenu.tsx','src/features/client/client-modal.tsx','src/features/cases/cases-page.tsx']) {
    const f = await read(p);
    assert.match(f, /c\.provider === 'demo'/);
    assert.match(f, /non vérifié/i);
  }
});
