import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../supabase/functions/onify-sync/index.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const workspace = 'espace-test';
const copie = (value) => JSON.parse(JSON.stringify(value));

function contexte({ tables = {}, plafond = 1000, erreurLecture, erreurRpc } = {}) {
  const stockage = new Map(Object.entries(tables).map(([table, rows]) => [table, copie(rows)]));
  const lectures = [];
  const ecritures = [];
  const rpcs = [];
  const evenements = [];
  let prochainId = 1;

  function requete(table) {
    const filtres = [];
    let colonnes = '*';
    let tri;
    let debut = 0;
    let taille = plafond;
    let unSeul = false;
    let operation = 'select';
    let donnees;
    let conflit;
    const api = {
      select(value = '*') { colonnes = value; return api; },
      eq(cle, valeur) { filtres.push((row) => row[cle] === valeur); return api; },
      not(cle, operateur, valeur) {
        assert.equal(operateur, 'is');
        assert.equal(valeur, null);
        filtres.push((row) => row[cle] != null);
        return api;
      },
      is(cle, valeur) { filtres.push((row) => (row[cle] ?? null) === valeur); return api; },
      or() { return api; },
      order(cle, options) { tri = { cle, options }; return api; },
      range(from, to) { debut = from; taille = to - from + 1; return api; },
      limit(value) { taille = value; return api; },
      maybeSingle() { unSeul = true; return api; },
      single() { unSeul = true; return api; },
      update(value) { operation = 'update'; donnees = value; return api; },
      insert(value) { operation = 'insert'; donnees = Array.isArray(value) ? value : [value]; return api; },
      upsert(value, options) {
        operation = 'upsert'; donnees = value; conflit = options.onConflict;
        return api;
      },
      then(resolve, reject) {
        return Promise.resolve().then(() => {
          const lignes = stockage.get(table) ?? [];
          if (operation === 'select') {
            lectures.push({ table, debut, taille, tri, colonnes });
            const erreur = erreurLecture?.({ table, debut, colonnes });
            if (erreur) return { data: null, error: { message: erreur } };
            let resultat = lignes.filter((row) => filtres.every((filtre) => filtre(row)));
            if (tri) {
              resultat.sort((a, b) => String(a[tri.cle] ?? '').localeCompare(String(b[tri.cle] ?? ''))
                * (tri.options?.ascending === false ? -1 : 1));
            }
            resultat = resultat.slice(debut, debut + Math.min(taille, plafond));
            if (colonnes !== '*') {
              const noms = colonnes.split(',').map((cle) => cle.trim());
              resultat = resultat.map((row) => Object.fromEntries(noms.map((cle) => [cle, row[cle]])));
            }
            return { data: unSeul ? (resultat[0] ?? null) : resultat, error: null };
          }
          evenements.push(`ecriture:${table}`);
          ecritures.push({ table, operation, conflit, donnees: copie(donnees) });
          const resultat = copie(lignes);
          if (operation === 'update') {
            for (const row of resultat) {
              if (filtres.every((filtre) => filtre(row))) Object.assign(row, donnees);
            }
          } else {
            const cles = (conflit ?? 'id').split(',');
            const touches = new Set();
            for (const row of donnees) {
              const index = operation === 'insert' ? -1 : resultat.findIndex((existant) =>
                cles.every((cle) => row[cle] != null && existant[cle] === row[cle]));
              if (index >= 0) {
                if (touches.has(index)) return { data: null, error: { message: 'cannot affect row a second time' } };
                touches.add(index);
                Object.assign(resultat[index], row);
              } else resultat.push({ id: `nouveau-${prochainId++}`, ...row });
            }
          }
          if (table === 'contacts') {
            const identifiants = new Set();
            for (const row of resultat) {
              if (!row.onify_customer_id) continue;
              const cle = `${row.workspace_id}:${row.onify_customer_id}`;
              if (identifiants.has(cle)) {
                return { data: null, error: { message: 'duplicate contacts_onify_customer_unique' } };
              }
              identifiants.add(cle);
            }
          }
          stockage.set(table, resultat);
          return { data: null, error: null };
        }).then(resolve, reject);
      },
    };
    return api;
  }

  const adminClient = {
    from: requete,
    async rpc(nom, args) {
      rpcs.push({ nom, args });
      evenements.push(`rpc:${nom}`);
      const erreur = erreurRpc?.(nom);
      return {
        data: nom === 'vault_read_secret' ? 'jeton-synthetique' : 0,
        error: erreur ? { message: erreur } : null,
      };
    },
  };
  const sandbox = {
    exports: {},
    URLSearchParams,
    Response,
    Deno: { env: { get() {} }, serve() {} },
    require(nom) {
      if (nom.endsWith('/google-ads.ts')) return { adminClient };
      if (nom.endsWith('/onify-invoices.ts')) return {};
      throw new Error(`Import inattendu : ${nom}`);
    },
    fetch: async () => new Response(JSON.stringify({ data: { data: [], pagination: {} } }), {
      headers: { 'Content-Type': 'application/json' },
    }),
  };
  runInNewContext(`${outputText}\nglobalThis.sujet = {
    syncContacts, syncGlassCases, syncInvoices, syncQuotes, loadFinancialCaseLinks,
    financialVehicleRegistration, resolveFinancialCaseLink, syncWorkspace,
  };`, sandbox);
  return { ...sandbox.sujet, stockage, lectures, ecritures, rpcs, evenements };
}

function contacts(nombre) {
  return Array.from({ length: nombre }, (_, index) => ({
    id: `contact-${String(index).padStart(4, '0')}`,
    workspace_id: workspace,
    onify_customer_id: `onify-${index}`,
    first_name: `Prenom ${index}`,
    last_name: `Nom ${index}`,
    phone: null,
    email: null,
  }));
}

test('les 1224 contacts sont indexes : une identite sur la premiere page ne vole pas le lien exact de la derniere', async () => {
  const existants = contacts(1224);
  // Meme ordre de grandeur que la base : 1224 contacts, dont 787 lies a
  // Onify. Le filtre final n'est pas tronque, mais la lecture initiale l'etait.
  for (let index = 786; index < 1223; index++) existants[index].onify_customer_id = null;
  existants[0].phone = '0600000001';
  const app = contexte({ tables: { contacts: existants } });
  const resultat = await app.syncContacts(workspace, [{ id: 'onify-1223', telephones: ['0600000001'], prenom: 'Mis a jour' }]);

  assert.equal(resultat.size, 787);
  assert.equal(resultat.get('onify-1223'), 'contact-1223');
  assert.equal(app.stockage.get('contacts')[0].onify_customer_id, 'onify-0');
  assert.equal(app.stockage.get('contacts')[1223].first_name, 'Mis a jour');
  assert.equal(app.stockage.get('contacts')[1223].last_name, 'Nom 1223');
  assert.equal(app.stockage.get('contacts').length, 1224);
  assert.ok(app.lectures.every((lecture) => lecture.tri?.cle === 'id' && lecture.taille === 500));
  assert.deepEqual(app.lectures.slice(0, 4).map((lecture) => lecture.debut), [0, 500, 1000, 1224]);
});

test('un plafond serveur inferieur a 500 ne tronque pas la liste ni la table de correspondance finale', async () => {
  const app = contexte({ tables: { contacts: contacts(1224) }, plafond: 127 });
  const resultat = await app.syncContacts(workspace, []);
  assert.equal(resultat.size, 1224);
  assert.equal(resultat.get('onify-1223'), 'contact-1223');
  assert.deepEqual(app.lectures.slice(0, 3).map((lecture) => lecture.debut), [0, 127, 254]);
  assert.equal(app.lectures.at(-1).debut, 1224);
});

test('une panne de lecture intermediaire interrompt avant toute ecriture de contacts', async () => {
  const app = contexte({
    tables: { contacts: contacts(1224) },
    erreurLecture: ({ debut }) => debut === 500 ? 'lecture refusee' : null,
  });
  await assert.rejects(app.syncContacts(workspace, [{ id: 'onify-1223' }]), /contacts: lecture refusee/);
  assert.equal(app.ecritures.length, 0);
});

test('une synchronisation incrementale ne reattribue jamais un contact deja lie a un autre identifiant Onify', async () => {
  const existants = contacts(1);
  existants[0].phone = '0600000001';
  existants[0].email = 'client@example.invalid';
  const app = contexte({ tables: { contacts: existants } });
  const resultat = await app.syncContacts(workspace, [{
    id: 'nouvel-onify', telephones: ['0600000001'], email: 'client@example.invalid',
  }]);
  assert.equal(app.stockage.get('contacts')[0].onify_customer_id, 'onify-0');
  assert.equal(app.stockage.get('contacts').length, 2);
  assert.notEqual(resultat.get('nouvel-onify'), resultat.get('onify-0'));
});

test('un contact local non lie reste rapprochable et deux fiches Onify ne le reclament pas ensemble', async () => {
  const local = { ...contacts(1)[0], onify_customer_id: null, phone: '0600000001' };
  const app = contexte({ tables: { contacts: [local] } });
  const resultat = await app.syncContacts(workspace, [
    { id: 'nouveau-a', telephones: ['0600000001'] },
    { id: 'nouveau-b', telephones: ['0600000001'] },
    { id: 'nouveau-b', telephones: ['0600000001'] },
  ]);
  assert.equal(resultat.get('nouveau-a'), local.id);
  assert.notEqual(resultat.get('nouveau-b'), local.id);
  assert.equal(app.stockage.get('contacts').length, 2);
});

test('les lectures paginees restent limitees a l espace concerne', async () => {
  const app = contexte({ tables: { contacts: [
    ...contacts(2),
    { ...contacts(1)[0], id: 'autre-contact', workspace_id: 'autre-espace' },
  ] } });
  const resultat = await app.syncContacts(workspace, []);
  assert.equal(resultat.size, 2);
  assert.equal(resultat.get('onify-0'), 'contact-0000');
});

test('les plaques des factures acceptent les variantes constatees et ignorent les champs vides ou malformes', () => {
  const app = contexte();
  for (const vehicule of [
    { immat: 'AA-123-BB' },
    { immatriculation: 'AA 123 BB' },
    { registration: 'aa123bb' },
    { plaque: 'AA-123-BB' },
    { immat: '  ', immatriculation: 'AA-123-BB' },
    { immat: {}, vehicle: { immat: 'AA-123-BB' } },
    { vehicle: { registration: 'AA-123-BB' } },
  ]) assert.equal(app.financialVehicleRegistration(vehicule), 'AA123BB');
  assert.equal(app.financialVehicleRegistration({ immat: 'AA-123-BB', vehicle: { immat: 'CC-456-DD' } }), 'AA123BB');
  assert.equal(app.financialVehicleRegistration({ immat: {}, vehicle: [] }), null);
  assert.equal(app.financialVehicleRegistration(null), null);
});

function dossier(index, extras = {}) {
  return {
    id: `dossier-${String(index).padStart(4, '0')}`,
    workspace_id: workspace,
    onify_glass_case_id: `glass-${index}`,
    affaire_id: `affaire-${index}`,
    contact_id: `contact-${index}`,
    case_number: `REFERENCE-${index}`,
    status: 'qualification',
    onify_vehicle_registration: `AA-${String(index).padStart(3, '0')}-BB`,
    ...extras,
  };
}

test('le rapprochement voit les dossiers apres la millieme ligne et conserve l ambiguite par contact', async () => {
  const dossiers = Array.from({ length: 1224 }, (_, index) => dossier(index));
  dossiers[1223].contact_id = dossiers[0].contact_id;
  dossiers[1223].onify_vehicle_registration = 'CC-456-DD';
  const app = contexte({ tables: { windscreen_cases: dossiers } });
  const liens = await app.loadFinancialCaseLinks(workspace);
  assert.equal(liens.byVehicle.size, 1224);
  assert.equal(liens.byContact.get(dossiers[0].contact_id), null);
  assert.equal(app.resolveFinancialCaseLink(dossiers[0].contact_id, { immat: 'CC-456-DD' }, liens)?.caseId, 'dossier-1223');
  assert.equal(app.resolveFinancialCaseLink(dossiers[0].contact_id, {}, liens), null);
});

test('une reponse Glass partielle preserve le vehicule deja connu et ne cree pas de doublon hors premiere page', async () => {
  const dossiers = Array.from({ length: 1224 }, (_, index) => dossier(index));
  dossiers[1223].onify_vehicle_registration = 'AA-123-BB';
  dossiers[1223].onify_vehicle_make = 'Renault';
  dossiers[1223].onify_vehicle_model = 'Clio';
  const app = contexte({ tables: { windscreen_cases: dossiers } });
  await app.syncGlassCases(workspace, [{ dossier_id: 'glass-1223', vehicule: { immatriculation: 'aa 123 bb' } }], new Map());
  const actualise = app.stockage.get('windscreen_cases').find((row) => row.id === 'dossier-1223');
  assert.equal(app.stockage.get('windscreen_cases').length, 1224);
  assert.equal(actualise.onify_vehicle_make, 'Renault');
  assert.equal(actualise.onify_vehicle_model, 'Clio');

  await app.syncGlassCases(workspace, [{ dossier_id: 'glass-1223' }], new Map());
  const sansVehicule = app.stockage.get('windscreen_cases').find((row) => row.id === 'dossier-1223');
  assert.equal(sansVehicule.onify_vehicle_registration, 'aa 123 bb');
  assert.equal(sansVehicule.onify_vehicle_make, 'Renault');
});

test('une nouvelle plaque ne reprend pas la marque ou le modele du vehicule precedent', async () => {
  const app = contexte({ tables: { windscreen_cases: [dossier(1, {
    onify_vehicle_registration: 'AA-123-BB',
    onify_vehicle_make: 'Renault',
    onify_vehicle_model: 'Clio',
  })] } });
  await app.syncGlassCases(workspace, [{ dossier_id: 'glass-1', vehicule: { immatriculation: 'CC-456-DD' } }], new Map());
  const actualise = app.stockage.get('windscreen_cases')[0];
  assert.equal(actualise.onify_vehicle_registration, 'CC-456-DD');
  assert.equal(actualise.onify_vehicle_make, null);
  assert.equal(actualise.onify_vehicle_model, null);
});

test('les factures et devis apres la millieme ligne conservent leurs liens existants', async () => {
  const documents = Array.from({ length: 1224 }, (_, index) => ({
    id: `document-${String(index).padStart(4, '0')}`,
    workspace_id: workspace,
    onify_invoice_id: `facture-${index}`,
    onify_quote_id: `devis-${index}`,
    case_id: `dossier-${index}`,
    affaire_id: `affaire-${index}`,
  }));
  const app = contexte({ tables: { invoices: documents, quotes: documents } });
  const liens = { byContact: new Map(), byVehicle: new Map() };
  const factures = await app.syncInvoices(workspace, [{ invoice_id: 'facture-1223' }], new Map(), liens);
  await app.syncQuotes(workspace, [{ quote_id: 'devis-1223' }], new Map(), liens);
  assert.equal(factures.size, 1224);
  assert.equal(factures.get('facture-1223'), 'document-1223');
  for (const table of ['invoices', 'quotes']) {
    const derniere = app.stockage.get(table).find((row) => row.id === 'document-1223');
    assert.equal(derniere.case_id, 'dossier-1223');
    assert.equal(derniere.affaire_id, 'affaire-1223');
  }
});

function connexion() {
  return {
    id: 'connexion-test', workspace_id: workspace, provider: 'onify',
    settings: { contact_sync_version: 2, glass_sync_version: 3 },
  };
}

test('la synchronisation appelle l enrichissement technique apres la propagation vehicule', async () => {
  const app = contexte({ tables: {
    contacts: contacts(1224), integration_connections: [connexion()],
  } });
  await app.syncWorkspace(workspace);
  const noms = app.rpcs.map((rpc) => rpc.nom);
  assert.ok(noms.indexOf('enrichir_vehicules_onify') > noms.indexOf('propager_vehicules_onify'));
  const enrichissement = app.rpcs.find((rpc) => rpc.nom === 'enrichir_vehicules_onify');
  assert.equal(enrichissement.args.p_workspace_id, workspace);
  assert.equal(app.lectures.filter((lecture) => lecture.table === 'contacts' && lecture.debut === 1224).length, 3);
  assert.equal(app.stockage.get('integration_connections')[0].status, 'connected');
});

test('un echec de projection vehicule ne marque pas la synchronisation reussie', async () => {
  const app = contexte({
    tables: { integration_connections: [connexion()] },
    erreurRpc: (nom) => nom === 'enrichir_vehicules_onify' ? 'projection refusee' : null,
  });
  await assert.rejects(app.syncWorkspace(workspace), /details véhicules Onify: projection refusee/);
  assert.equal(app.stockage.get('integration_connections')[0].status, undefined);
  assert.equal(app.ecritures.some((write) => write.table === 'integration_connections'), false);
});
