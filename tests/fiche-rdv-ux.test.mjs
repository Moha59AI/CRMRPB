import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('le lien ouvre le rendez-vous demandé au jour affiché dans le planning', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/features/calendar/lien-rendez-vous-planning.ts', import.meta.url))],
    bundle: true, write: false, format: 'esm', platform: 'node',
  });
  const { lienRendezVousPlanning } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
  const avant = process.env.TZ;
  try {
    process.env.TZ = 'Europe/Paris';
    const lien = new URL(lienRendezVousPlanning({ id: 'fiche & neuf', start_time: '2026-12-15T23:15:00Z' }), 'https://crm.example.test');
    assert.equal(lien.pathname, '/calendar');
    assert.equal(lien.searchParams.get('rdv'), 'fiche & neuf');
    assert.equal(lien.searchParams.get('jour'), '2026-12-16');
  } finally {
    if (avant === undefined) delete process.env.TZ;
    else process.env.TZ = avant;
  }
});

test('la commerciale peut lancer le RDV depuis la barre mobile sans changer les permissions', async () => {
  const fiche = await read('src/features/dossier/dossier-modal.tsx');
  const mobile = fiche.slice(fiche.indexOf('actionsMobile={'), fiche.indexOf('<DossierContenu'));
  assert.match(mobile, /peutGererRendezVous && \(\s*<ActionMobile icone=\{CalendarPlus\} label="RDV" principale/);
  const clic = fiche.slice(fiche.indexOf('function ouvrirRendezVousDansPlanning'), fiche.indexOf('const [fermetureDemandee'));
  assert.match(clic, /if \(brouillon.estModifie \|\| majLead.isPending\)/);
  assert.match(clic, /return;[\s\S]+navigate\(lienRendezVousPlanning\(rdv\)\)/);
  const section = await read('src/features/dossier/rendez-vous-fiche-panel.tsx');
  assert.match(section, /onVoirPlanning\(rdv\)/);
  assert.match(section, /Adresse de l’atelier non renseignée/);
});

test('un nouveau RDV atelier exige une adresse propre sans effacer une saisie manuelle', async () => {
  const formulaire = await read('src/features/calendar/appointment-dialog.tsx');
  assert.match(formulaire, /if \(atelier && adresseReprise\) \{[\s\S]*?form.setValue\('address', ''\)[\s\S]*?setLieu\(null\)/);
  assert.match(formulaire, /!form.getValues\('at_workshop'\) && !form.getValues\('address'\)\?\.trim\(\)/);
  assert.match(formulaire, /if \(ficheIntervention && values.type === 'intervention' && values.at_workshop && !values.address\?\.trim\(\)\) \{[\s\S]*?form.setError\('address'[\s\S]*?return;/);
  assert.match(formulaire, /erreur=\{errors.address\?\.message\}/);
});
