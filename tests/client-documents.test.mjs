import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('le portail documentaire ne rend ni le bucket ni les tables publics', async () => {
  const migration = await read('supabase/migrations/20260907120000_portail_documents_client.sql');
  assert.match(migration, /client_document_requests enable row level security/);
  assert.match(migration, /client_document_items enable row level security/);
  assert.match(migration, /'client-documents', 'client-documents', false/);
  assert.equal((migration.match(/create policy "(?:select|insert|update|delete)_client_document_requests"/g) ?? []).length, 4);
  assert.equal((migration.match(/create policy "(?:select|insert|update|delete)_client_document_items"/g) ?? []).length, 4);
  assert.doesNotMatch(migration, /to anon/);
});

test('le lien court conserve un code aleatoire robuste et seule son empreinte est stockee', async () => {
  const migration = await read('supabase/migrations/20260914150000_client_document_portal_settings.sql');
  const edge = await read('supabase/functions/client-documents/index.ts');
  const service = await read('src/services/client-documents-service.ts');
  const routes = await read('src/app/app-routes.tsx');
  assert.match(migration, /gen_random_bytes\(18\)/);
  assert.match(migration, /digest\(convert_to\(v_token, 'UTF8'\), 'sha256'\)/);
  assert.match(edge, /\[0-9a-f\]\{64\}/);
  assert.match(edge, /\[A-Za-z0-9_-\]\{24\}/);
  assert.match(edge, /sha256\(token\)/);
  assert.match(service, /\/d\/\$\{encodeURIComponent\(token\)\}/);
  assert.match(routes, /path="\/d\/:token"/);
});

test('les depots refusent les formats dangereux et les fichiers trop lourds', async () => {
  const edge = await read('supabase/functions/client-documents/index.ts');
  assert.match(edge, /application\/pdf/);
  assert.match(edge, /image\/jpeg/);
  assert.match(edge, /12 \* 1024 \* 1024/);
  assert.match(edge, /createSignedUploadUrl/);
  assert.match(edge, /startsWith\(expectedPrefix\)/);
});

test('la fiche et les relances préparent le lien dans le parcours Onoff', async () => {
  const routes = await read('src/app/app-routes.tsx');
  const fiche = await read('src/features/dossier/dossier-modal.tsx');
  const relances = await read('src/features/relances/relances-page.tsx');
  const panel = await read('src/features/dossier/documents-client-panel.tsx');
  const service = await read('src/services/client-documents-service.ts');
  assert.match(routes, /path="\/documents"/);
  const dialog = await read('src/features/client-documents/onoff-document-dialog.tsx');
  for (const screen of [fiche, relances, panel]) {
    assert.match(screen, /onoffDocuments\.open\(/);
    assert.match(screen, /onoffDocuments\.dialog/);
  }
  assert.match(dialog, /prepareClientDocumentRequest\(leadId\)/);
  assert.match(dialog, /https:\/\/phone\.onoffbusiness\.com\//);
  assert.doesNotMatch(dialog, /journaliserPreparationContact|window\.location|sms:|documents_requested/);
  assert.match(panel, /Collecte des documents/);
  assert.match(service, /https:\/\/crm\.relaisparebrise\.fr/);
  assert.match(service, /\/d\/\$\{encodeURIComponent\(token\)\}/);
  assert.doesNotMatch(service, /https:\/\/client\.relaisparebrise\.fr\/documents/);
});

test('le portail rassure le client sur le cadeau reellement choisi', async () => {
  const edge = await read('supabase/functions/client-documents/index.ts');
  const page = await read('src/features/client-documents/client-documents-page.tsx');
  const service = await read('src/services/client-documents-service.ts');
  assert.match(edge, /select\('first_name, last_name, offer'\)/);
  assert.match(edge, /selected_offer: lead\.offer/);
  assert.match(service, /selected_offer: string \| null/);
  assert.match(page, /Votre cadeau est réservé/);
  assert.match(page, /data\.selected_offer/);
});

test('le client voit que chaque document est recu puis traite par l equipe', async () => {
  const page = await read('src/features/client-documents/client-documents-page.tsx');

  assert.match(page, /Document bien reçu/);
  assert.match(page, /Toutes les pièces nécessaires sont bien reçues/);
  assert.match(page, /Vous n’avez rien d’autre à faire pour le moment/);
  assert.match(page, /Vous pouvez en ajouter d’autres si nécessaire/);
  assert.match(page, /aria-live="polite"/);
  assert.match(page, /1\. Documents reçus/);
  assert.match(page, /2\. Vérification/);
  assert.match(page, /3\. Prochaine étape/);
});

test('la collecte demande les deux pieces obligatoires et propose deux pieces facultatives', async () => {
  const migration = await read('supabase/migrations/20260914120000_client_document_types.sql');
  const page = await read('src/features/client-documents/client-documents-page.tsx');

  assert.match(migration, /'registration', 'Carte grise', true/);
  assert.match(migration, /'insurance_cert', 'Attestation d’assurance', true/);
  assert.match(migration, /'technical_inspection', 'Contrôle technique', false/);
  assert.match(migration, /'other', 'Autre document', false/);
  assert.match(migration, /document_type in \([\s\S]*'technical_inspection'[\s\S]*'other'/);
  assert.match(page, /\{item\.required \? 'Obligatoire' : 'Facultatif'\}/);
  assert.match(page, /itemTypes\.has\('technical_inspection'\)/);
  assert.match(page, /itemTypes\.has\('other'\)/);
});

test('les reglages permettent de personnaliser le portail sans contourner les droits', async () => {
  const migration = await read('supabase/migrations/20260914150000_client_document_portal_settings.sql');
  const settingsPage = await read('src/features/client-documents/client-document-settings-page.tsx');
  const settingsService = await read('src/features/client-documents/client-document-settings-service.ts');
  const routes = await read('src/app/app-routes.tsx');
  const navigation = await read('src/config/navigation.ts');
  const permissions = await read('src/config/permissions.ts');
  const edge = await read('supabase/functions/client-documents/index.ts');

  assert.match(migration, /client_document_portal_settings enable row level security/);
  assert.equal((migration.match(/create policy "(?:select|insert|update|delete)_client_document_portal_settings"/g) ?? []).length, 4);
  assert.match(migration, /valid_client_document_rules/);
  assert.match(migration, /v_role not in \('admin', 'manager'\)/);
  assert.match(migration, /request\.status = 'open'/);
  assert.match(settingsService, /if \(error\) throw new Error\(error\.message\)/);
  assert.match(settingsService, /save_client_document_portal_settings/);
  assert.match(settingsPage, /Aperçu client/);
  assert.match(settingsPage, /Afficher le cadeau choisi/);
  assert.match(settingsPage, /Obligatoire/);
  assert.match(settingsPage, /migration des réglages documentaires doit être appliquée/);
  assert.match(routes, /path="documents" element=\{charger\(<ClientDocumentSettingsPage/);
  assert.match(navigation, /path: '\/settings\/documents'/);
  assert.match(permissions, /'\/settings\/documents': \['admin', 'manager'\]/);
  assert.match(edge, /client_document_portal_settings/);
  assert.match(edge, /visibleDocumentTypes/);
});

/*
 * Ce test exigeait l'inverse : l'alerte ne devait porter aucune donnee
 * client. La regle a ete levee a la demande explicite de l'equipe -- « il
 * faut que le nom du client soit precise ». L'alerte part vers l'adresse
 * interne de l'entreprise, sur ses propres clients ; c'est sa decision.
 *
 * Ce qui reste interdit n'a pas change : le mail ne transporte jamais le
 * document ni un lien vers le fichier. Il nomme, et renvoie vers le CRM, ou
 * la lecture demande une session.
 */
test('chaque depot prepare une alerte email interne qui nomme le client sans joindre la piece', async () => {
  const edge = await read('supabase/functions/client-documents/index.ts');
  const notification = await read('supabase/functions/_shared/document-notification.ts');
  const migration = await read('supabase/migrations/20260907120000_portail_documents_client.sql');
  assert.match(edge, /notifyDocumentDeposit/);
  assert.match(notification, /https:\/\/api\.resend\.com\/emails/);
  assert.match(notification, /DOCUMENT_NOTIFICATION_EMAIL/);
  assert.match(notification, /contact@relaisparebrise\.fr/);
  assert.ok(notification.includes('subject: `Document reçu — ${nomClient}`'));

  // Le document lui-meme ne sort pas : pas de piece jointe, pas d'URL
  // signee vers le stockage.
  const corpsMail = notification.slice(
    notification.indexOf('api.resend.com/emails'),
    notification.indexOf('if (!response.ok)'),
  );
  assert.ok(!corpsMail.includes('createSignedUrl'));
  assert.ok(!corpsMail.includes('attachments'));
  assert.ok(!corpsMail.includes('storage_path'));

  assert.match(migration, /notification_email_sent_at timestamptz/);
  assert.match(migration, /notification_email_error text/);
});

test('la fiche client consolide les documents de toutes ses interventions', async () => {
  const modal = await read('src/features/client/client-modal.tsx');
  const history = await read('src/features/client-documents/client-document-history.tsx');
  const service = await read('src/services/client-documents-service.ts');
  assert.match(modal, /cle: 'documents'/);
  assert.match(modal, /<ClientDocumentHistory/);
  assert.match(history, /Documents de toutes les interventions/);
  assert.match(service, /fetchClientDocumentHistory/);
});

test('les documents signes s affichent directement dans les fiches', async () => {
  const service = await read('src/services/client-documents-service.ts');
  const panel = await read('src/features/dossier/documents-client-panel.tsx');
  const history = await read('src/features/client-documents/client-document-history.tsx');
  const preview = await read('src/features/client-documents/staff-document-preview.tsx');

  assert.match(service, /createSignedUrl\(path, 3600\)/);
  assert.match(preview, /createStaffDocumentPreviewUrl\(storagePath\)/);
  assert.match(preview, /<iframe[\s\S]*src=\{`\$\{preview\.data\}/);
  assert.match(preview, /<img[\s\S]*src=\{preview\.data\}/);
  assert.match(preview, /loading="lazy"/);
  assert.match(preview, /Télécharger/);
  assert.match(panel, /<StaffDocumentPreview/);
  assert.match(history, /<StaffDocumentPreview/);
  assert.doesNotMatch(panel, /StaffDocumentLink/);
  assert.doesNotMatch(history, /StaffDocumentLink/);
});

test('un nouveau lien ne masque pas les documents deja recus', async () => {
  const service = await read('src/services/client-documents-service.ts');
  const panel = await read('src/features/dossier/documents-client-panel.tsx');

  assert.match(service, /fetchClientDocumentRequests/);
  assert.match(service, /requests\.map\(\(request\) =>/);
  assert.match(panel, /slice\(1\)\.flatMap/);
  assert.match(panel, /Documents déjà reçus/);
  assert.match(panel, /restent disponibles même lorsqu’un nouveau lien a été créé/);
});

test('la relance SMS renouvelle le lien sans perdre les documents deja recus', async () => {
  const migration = await read('supabase/migrations/20261104100000_client_document_sms_reminder.sql');
  const service = await read('src/services/client-documents-service.ts');
  const panel = await read('src/features/dossier/documents-client-panel.tsx');
  const message = await read('src/features/client-documents/document-reminder-message.ts');

  assert.match(migration, /renew_client_document_request_link/);
  assert.match(migration, /gen_random_bytes\(18\)/);
  assert.match(migration, /digest\(convert_to\(v_token, 'UTF8'\), 'sha256'\)/);
  assert.match(migration, /update public\.client_document_requests request/);
  assert.doesNotMatch(migration, /insert into public\.client_document_requests/);
  assert.match(migration, /item\.required/);
  assert.match(migration, /item\.status not in \('uploaded', 'validated'\)/);
  assert.match(migration, /v_role not in \('admin', 'manager', 'advisor'\)/);

  assert.match(service, /renewClientDocumentRequestLink/);
  assert.match(service, /renew_client_document_request_link/);
  assert.match(panel, /Relancer par SMS/);
  const dialog = await read('src/features/client-documents/onoff-document-dialog.tsx');
  const sms = await read('src/features/client-documents/onoff-document-message.ts');
  assert.match(sms, /documentReminderMessage/);
  assert.match(dialog, /renewClientDocumentRequestLink\(latest.id\)/);
  assert.doesNotMatch(panel, /journaliserPreparationContact|sms:/);
  assert.doesNotMatch(panel, /status: 'sent'/);
  assert.match(message, /il nous manque encore/);
  assert.match(message, /Relais Pare-Brise/);
});

test('une relance ne fait pas reculer un dossier dont les pieces sont deja completes', async () => {
  const service = await read('src/services/client-documents-service.ts');
  const fiche = await read('src/features/dossier/dossier-modal.tsx');
  const portal = await read('supabase/functions/client-documents/index.ts');
  const website = await read('supabase/functions/inbound-webhook/index.ts');
  const repair = await read('supabase/migrations/20261127110000_preserver_etape_documents_complets.sql');

  assert.match(service, /hasCompletedRequest = requests\.some/);
  assert.match(service, /current && current\.status !== 'complete'/);
  const receipt = await read('supabase/migrations/20261230212000_onoff_document_receipt.sql');
  assert.doesNotMatch(fiche, /majLead\.mutate\(\{ status: 'documents_requested'/);
  assert.match(receipt, /not exists \([\s\S]*r\.status = 'complete'/);
  assert.match(receipt, /l\.status in \('new','to_call','calling','nrp','interested'\)/);

  for (const source of [portal, website]) {
    assert.match(source, /const mutableLeadStatuses = complete/);
    const incompleteStatuses = source.slice(
      source.indexOf("const mutableLeadStatuses = complete"),
      source.indexOf(".in('status', mutableLeadStatuses)") + 40,
    );
    assert.match(incompleteStatuses, /documents_requested/);
    assert.equal((incompleteStatuses.match(/documents_received/g) ?? []).length, 1);
  }

  assert.match(repair, /lead\.status = 'documents_requested'/);
  assert.match(repair, /request\.status = 'complete'/);
  assert.match(repair, /status = 'documents_received'/);
});

test('une categorie accepte plusieurs fichiers sans ecraser les depots precedents', async () => {
  const migration = await read('supabase/migrations/20261109100000_client_document_multiple_files.sql');
  const edge = await read('supabase/functions/client-documents/index.ts');
  const service = await read('src/services/client-documents-service.ts');
  const page = await read('src/features/client-documents/client-documents-page.tsx');
  const panel = await read('src/features/dossier/documents-client-panel.tsx');

  assert.match(migration, /create table if not exists public\.client_document_files/);
  assert.match(migration, /foreign key \(item_id, request_id, workspace_id\)/);
  assert.match(migration, /client_document_files enable row level security/);
  assert.match(migration, /on conflict \(storage_path\) do nothing/);
  assert.doesNotMatch(migration, /update public\.client_document_requests/);
  assert.doesNotMatch(migration, /delete from public\.client_document_requests/);
  assert.doesNotMatch(migration, /token_hash|revoked_at/);
  assert.match(edge, /\.from\('client_document_files'\)\.upsert/);
  assert.doesNotMatch(edge, /item\.storage_path && item\.storage_path !== path/);
  assert.match(service, /clientDocumentFiles/);
  assert.match(service, /\.from\('client_document_files'\)/);
  assert.match(page, /multiple/);
  assert.match(page, /Ajouter d’autres fichiers/);
  assert.match(panel, /clientDocumentFiles\(item\)/);
});

test('la fiche client affiche l activite du lien documentaire sans tracer l adresse IP', async () => {
  const migration = await read('supabase/migrations/20261008140000_activite_portail_documents.sql');
  const edge = await read('supabase/functions/client-documents/index.ts');
  const service = await read('src/services/client-documents-service.ts');
  const history = await read('src/features/client-documents/client-document-history.tsx');
  const panel = await read('src/features/dossier/documents-client-panel.tsx');
  const timeline = await read('src/features/client-documents/client-document-activity-timeline.tsx');

  assert.match(migration, /create table if not exists client_document_activity/);
  assert.match(migration, /client_document_activity enable row level security/);
  assert.match(migration, /create policy "select_client_document_activity"/);
  assert.doesNotMatch(migration, /to anon/);
  assert.doesNotMatch(migration, /ip_address|user_agent/);

  assert.match(edge, /recordActivity\(request, req, 'link_opened'\)/);
  assert.match(edge, /recordActivity\(request, req, 'upload_started'/);
  assert.match(edge, /recordActivity\(request, req, 'document_uploaded'/);
  assert.match(edge, /recordActivity\(request, req, 'request_completed'\)/);
  assert.match(edge, /fiveMinutesAgo/);
  assert.doesNotMatch(edge, /ip_address:/);
  assert.doesNotMatch(edge, /user_agent:/);

  assert.match(service, /client_document_activity/);
  assert.match(service, /last_opened_at/);
  assert.match(history, /ClientDocumentActivityTimeline/);
  assert.match(panel, /ClientDocumentActivityTimeline/);
  assert.match(history, /refetchInterval: 30_000/);
  assert.match(panel, /refetchInterval: 30_000/);
  assert.match(timeline, /Activité documentaire/);
  assert.match(timeline, /Lien ouvert par le client/);
  assert.match(timeline, /Aucune activité documentaire pour le moment/);
});
