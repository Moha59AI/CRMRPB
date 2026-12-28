import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('le parcours commercial distingue le lead, les pieces et le dossier Onify', async () => {
  const shared = await read('src/features/leads/lead-shared.ts');
  const debutParcoursTechnique = shared.indexOf('export const leadJourneyStages');
  const finParcoursTechnique = shared.indexOf('] as const;', debutParcoursTechnique);
  const parcoursTechnique = shared.slice(debutParcoursTechnique, finParcoursTechnique);

  const labels = [
    'Nouveau lead',
    'NRP',
    'Qualifié',
    'Attente documents',
    'Prêt Onify',
    'Suivi Onify',
    'RDV pris',
    'Intervention réalisée',
    'Facturation',
    'SAV',
    'Perdu',
    'Clôturé',
  ];
  for (const label of labels) assert.match(parcoursTechnique, new RegExp(`label: '${label}'`));
  assert.equal((parcoursTechnique.match(/key: '(nouveau|nrp|qualifie|documents|onify_ready|onify|rdv|intervention|finance|sav|perdu|cloture)'/g) ?? []).length, 12);
  assert.doesNotMatch(shared, /key: 'onify_created'/);
});

test('la commerciale voit un funnel simplifie en cinq files de travail', async () => {
  const shared = await read('src/features/leads/lead-shared.ts');
  const page = await read('src/features/leads/leads-page.tsx');

  const debutFunnel = shared.indexOf('export const commercialFunnelStages');
  const finFunnel = shared.indexOf('] as const;', debutFunnel);
  const funnel = shared.slice(debutFunnel, finFunnel);

  for (const label of ['À contacter', 'Qualifié', 'Documents', 'À planifier', 'RDV pris']) {
    assert.match(funnel, new RegExp(`label: '${label}'`));
  }
  assert.equal((funnel.match(/key: '(nouveau|qualifie|documents|onify_ready|rdv)'/g) ?? []).length, 5);
  assert.match(funnel, /statuses: \['new', 'to_call', 'calling', 'nrp'\]/);
  assert.match(funnel, /statuses: \['documents_received', 'onify_processing'\]/);
  assert.match(shared, /statuses: \['payment_pending', 'converted'\]/);
  assert.match(shared, /commercialPipelineStages\.map/);
  assert.match(page, /commercialFunnelStages\.map/);
  assert.match(page, /commercialStageForStatus\(l\.status\)/);
  assert.match(shared, /key: 'intervention',[\s\S]*?statuses: \['intervention_done'\]/);
  assert.match(page, /'Perdus' : 'Clôturés'/);
  assert.match(page, /const consulteUneSortie = commercialExitStages\.some/);
  assert.match(page, /estTelephone \|\| consulteUneSortie[\s\S]*?<ListeMobile/);
  assert.match(page, /profileCourant\?\.role === 'advisor' \? 'kanban' : 'table'/);
  assert.match(page, /Prochaine action/);
});

test('les statuts techniques sont separes pour suivre la creation Onify', async () => {
  const shared = await read('src/features/leads/lead-shared.ts');
  const service = await read('src/services/leads-service.ts');

  assert.match(shared, /statuses: \['new', 'to_call', 'calling'\]/);
  assert.match(shared, /key: 'documents',[\s\S]*?statuses: \['documents_requested'\]/);
  assert.match(shared, /key: 'onify_ready',[\s\S]*?statuses: \['documents_received'\]/);
  assert.match(shared, /key: 'onify',[\s\S]*?statuses: \['onify_processing'\]/);
  assert.match(shared, /key: 'intervention',[\s\S]*?statuses: \['intervention_done'\]/);
  assert.match(shared, /key: 'finance',[\s\S]*?statuses: \['payment_pending'\]/);
  assert.match(shared, /automated: true/);
  assert.doesNotMatch(shared, /glass_created/);
  assert.match(service, /query\.in\('status', \[\.\.\.params\.statuses\]\)/);
});

test('le filtre attente documents exclut les dossiers dont les pieces sont recues', async () => {
  const shared = await read('src/features/leads/lead-shared.ts');
  const page = await read('src/features/leads/leads-page.tsx');

  assert.match(
    shared,
    /key: 'documents',[\s\S]*?statuses: \['documents_requested'\]/,
  );
  assert.match(
    shared,
    /key: 'onify_ready',[\s\S]*?statuses: \['documents_received'\]/,
  );
  assert.match(page, /statuses: leadStatusesForFilter\(statusFilter\)/);
  assert.match(page, /leadStatusFilterOptions\.map\(\(option\) =>/);
});

test('perdu et cloture demandent confirmation et le succes attend la base', async () => {
  const pipeline = await read('src/features/leads/lead-pipeline.tsx');
  const page = await read('src/features/leads/leads-page.tsx');

  assert.match(pipeline, /if \(etape\.terminal\)/);
  assert.match(pipeline, /Marquer ce lead comme perdu \?/);
  assert.match(pipeline, /Clôturer ce dossier \?/);
  assert.match(page, /onSuccess: \(_, variables\) =>/);
  assert.match(page, /toast\.success\(`Étape changée/);
  assert.doesNotMatch(page, /updateStatusMutation\.mutate\([^;]+;\s*toast\.success/s);
});

test('la fiche montre les rendez-vous Onify sans recréer de créneau ou clôturer le dossier', async () => {
  const dossier = await read('src/features/dossier/dossier-modal.tsx');
  const agenda = await read('src/features/calendar/calendar-page.tsx');

  const dialogue = await read('src/features/calendar/appointment-dialog.tsx');
  const panneau = await read('src/features/dossier/rendez-vous-fiche-panel.tsx');
  assert.match(dossier, /onVoirRendezVous=\{\(\) => setOnglet\('rdv'\)\}/);
  assert.match(panneau, /fetchRendezVousFiche\(leadId\)/);
  assert.match(panneau, /Ouvrir Onify/);
  assert.match(dialogue, /lead_id: ficheIntervention\?\.id/);
  assert.match(dialogue, /form\.setValue\('leadId', id\)/);
  assert.doesNotMatch(dossier, /createAppointment|<AppointmentDialog/);
  assert.doesNotMatch(dossier, /updateLead\([^)]*status: '(?:appointment_scheduled|converted)'/);
  assert.match(agenda, /await updateAppointment\(id, updates\)/);
  assert.doesNotMatch(agenda, /updateLead\([^)]*status: '(?:appointment_scheduled|converted)'/);
  assert.match(agenda, /queryKey: \['leads-funnel-summary'\]/);
});

test('les resultats d appel utilisent le meme vocabulaire', async () => {
  const resultats = await read('src/features/relances/resultat-appel.ts');
  const dialogue = await read('src/features/relances/components/dialogue-resultat-appel.tsx');
  const sms = await read('src/features/relances/preparer-sms-nrp.ts');

  assert.match(resultats, /label: 'Qualifié'/);
  assert.match(resultats, /label: 'Attente documents'/);
  assert.match(resultats, /label: 'RDV pris'/);
  assert.match(resultats, /label: 'Clôturé'/);
  assert.doesNotMatch(resultats, /label: 'Intéressé'/);
  assert.doesNotMatch(resultats, /label: 'Documents demandés'/);
  assert.match(dialogue, /Enregistrer sans SMS/);
  assert.match(dialogue, /Enregistrer \+ SMS/);
  assert.match(dialogue, /envoyerSmsNrp: choisi\.cle === 'sans_reponse'/);
  assert.match(sms, /fetchLeadById/);
  assert.match(sms, /messageNrp\(lead/);
  assert.match(sms, /journaliserAction\(relance, 'sms_outbound', message\)/);
});

test('le journal SMS des relances renseigne le workspace requis par RLS', async () => {
  const relancesService = await read('src/services/relances-service.ts');

  assert.match(relancesService, /import \{ journaliserPreparationContact, createNote, createActivity \} from '@\/services\/activity-service'/);
  assert.match(relancesService, /await journaliserPreparationContact\(\{/);
  assert.doesNotMatch(
    relancesService,
    /supabase\.from\('communications'\)\.insert\(\{/,
    'la journalisation ne doit pas contourner le service qui ajoute workspace_id',
  );
});

test('les étapes sont visibles et modifiables depuis la fiche, sans changer le Kanban', async () => {
  const dossier = await read('src/features/dossier/dossier-modal.tsx');
  const pipeline = await read('src/features/leads/lead-pipeline.tsx');
  const service = await read('src/services/leads-service.ts');

  assert.doesNotMatch(dossier, /<details[\s\S]*?Étapes du dossier/);
  assert.match(dossier, /<LeadPipeline[\s\S]*?statut=\{lead.status\}[\s\S]*?\{ status: statut \}[\s\S]*?desactive=\{majLead.isPending\}/);
  assert.match(dossier, /await queryClient.invalidateQueries\(\{ queryKey: \['lead', leadId\]/);
  assert.match(pipeline, /aria-label="Étapes du dossier"/);
  assert.match(pipeline, /className="flex flex-wrap/);
  assert.doesNotMatch(pipeline, /etape\.automated/);
  assert.match(pipeline, /if \(desactive \|\| etape.key === etapeCourante.key\) return;/);
  assert.match(pipeline, /ne crée pas de facture et ne marque aucun paiement/);
  assert.match(service, /requete.select\('status'\).maybeSingle\(\)/);
  assert.match(service, /if \(!data\) return \{ error:/);
});

test('les notes récentes et leur saisie sont accessibles avant l’offre', async () => {
  const contenu = await read('src/features/dossier/dossier-contenu.tsx');
  const dossier = await read('src/features/dossier/dossier-modal.tsx');
  const resume = await read('src/features/dossier/lead-overview-summary.tsx');
  const notes = contenu.indexOf('aria-label="Notes du dossier"');
  assert.ok(notes >= 0 && notes < contenu.indexOf('<LeadOverviewSummary'));
  assert.match(contenu, /aria-label="Liste des notes du dossier"\s+tabIndex=\{0\}/);
  assert.match(contenu, /max-h-56 overflow-y-auto/);
  assert.match(contenu, /notes.map\(\(note, index\)/);
  assert.match(contenu, /recente=\{index === 0\}/);
  assert.match(contenu, /defilementNotes\.current\?\.scrollTo/);
  assert.doesNotMatch(contenu, /notes\.slice\(/);
  assert.match(contenu, /whitespace-pre-wrap break-words/);
  assert.match(contenu, /createNote\(\{ lead_id: lead.id, content: nouvelleNote.trim\(\) \}\)/);
  assert.match(dossier, /<DossierContenu\s+key=\{lead.id\}/);
  assert.match(resume, /<OffreDossier/);
  assert.doesNotMatch(contenu, /titre="Note rapide"/);
});
