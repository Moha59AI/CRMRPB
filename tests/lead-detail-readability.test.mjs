import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const contenu = await readFile(
  new URL('../src/features/dossier/dossier-contenu.tsx', import.meta.url),
  'utf8',
);
const resume = await readFile(
  new URL('../src/features/dossier/lead-overview-summary.tsx', import.meta.url),
  'utf8',
);

const modal = await readFile(new URL('../src/features/dossier/dossier-modal.tsx', import.meta.url), 'utf8');
const rdv = await readFile(new URL('../src/features/dossier/rendez-vous-fiche-panel.tsx', import.meta.url), 'utf8');

test('la prochaine action précède la saisie et le premier écran rassemble les champs et l’offre', () => {
  assert.match(contenu, /<ProchaineAction lead=\{lead\}[\s\S]*<LeadOverviewSummary[\s\S]*lead=\{lead\}[\s\S]*onUpdate=\{onUpdate\}/);
  assert.match(resume, /titre="Coordonnées du client"[\s\S]*titre="Véhicule et assurance"[\s\S]*<OffreDossier/);
  assert.match(resume, /Détails du vitrage et de la franchise/);
  assert.match(resume, /manquantsClient/);
  assert.match(resume, /manquantsVehicule/);
});

test('la fiche laisse le choix du modèle modifier le brouillon, avec saisie manuelle en secours', async () => {
  const champ = await readFile(new URL('../src/features/offres/modele-offre-editor.tsx', import.meta.url), 'utf8');
  assert.match(resume, /<ModeleOffreEditor/);
  assert.match(champ, /label="Modèle du véhicule"|>Modèle du véhicule</);
  assert.match(champ, /onUpdate\(\{ vehicle_make: marque, vehicle_model: modele,/);
  assert.match(champ, /famille\?\.marque !== marque \|\| famille\?\.modele !== modele\) \? \{ offer_variant_id: null \}/);
  assert.match(champ, /Saisir marque ou modèle sans créer d’offre/);
  assert.match(resume, /<LeadAddressFields/);
  assert.match(resume, /<ChampAssureur/);
  assert.match(resume, /intervention_address/);
  assert.match(resume, /Adresse d’intervention, si différente/);
});

test('les modifications restent dans le brouillon explicite et un seul bouton enregistre', () => {
  assert.match(contenu, /onUpdate=\{onUpdate\}/);
  assert.match(resume, /Une seule sauvegarde pour la fiche/);
  assert.match(modal, /onUpdate=\{brouillon.modifier\}/);
  assert.doesNotMatch(resume, /updateLead|supabase/);
  assert.match(modal, /<BarreEnregistrement/);
});

test('la fiche ne prend pas de rendez-vous en doublon, sans perdre la mention atelier', () => {
  assert.match(contenu, /onglet === 'rdv'/);
  assert.match(rdv, /La prise et la modification des créneaux se font dans Onify/);
  assert.match(rdv, /RDV en atelier/);
  assert.doesNotMatch(modal, /<AppointmentDialog|createAppointment/);
  assert.match(modal, /ouvrirSms/);
});

test('le formulaire inferieur en doublon est retire', () => {
  assert.doesNotMatch(contenu, /Modifier la fiche|EditionLead/);
  assert.doesNotMatch(contenu, /<LeadIdentity|<LeadQualification/);
  assert.doesNotMatch(contenu, /<Accordion/);
});

test('la note rapide et les derniers echanges restent directement accessibles', () => {
  assert.match(contenu, /aria-label="Notes du dossier"/);
  assert.match(contenu, /<Bloc titre="Derniers échanges">/);
  assert.match(contenu, /Voir tout l’historique/);
});
