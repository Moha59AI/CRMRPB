import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const worker = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const origine = 'https://crm.relaisparebrise.fr';
const moduleUrl = `${origine}/assets/settings-layout-C7jboIUL.js`;

function reponse(contenu, type = 'text/javascript', status = 200) {
  const resultat = new Response(contenu, { status, headers: { 'Content-Type': type } });
  // Node construit des reponses "default"; un fetch de meme origine dans le
  // navigateur fournit le type "basic" que verifie le worker.
  Object.defineProperty(resultat, 'type', { value: 'basic' });
  return resultat;
}

function demarrer({ panne, entrees = [], reseau } = {}) {
  const evenements = new Map();
  const stock = new Map(entrees);
  const appels = { reseau: 0, ecritures: 0, suppressions: 0, claim: 0 };
  const cle = (requete) => typeof requete === 'string' ? requete : requete.url;
  const verifier = (operation) => {
    if (panne === operation) throw new Error(`CacheStorage: ${operation}`);
  };
  const cache = {
    async match(requete) {
      verifier('match');
      return stock.get(cle(requete));
    },
    async put(requete, valeur) {
      appels.ecritures++;
      verifier('put');
      stock.set(cle(requete), valeur);
    },
    async delete(requete) {
      appels.suppressions++;
      verifier('delete');
      return stock.delete(cle(requete));
    },
  };
  const contexte = {
    URL,
    Response,
    self: {
      location: { origin: origine },
      addEventListener: (nom, action) => evenements.set(nom, action),
      clients: { claim: async () => { appels.claim++; } },
    },
    caches: {
      async open() { verifier('open'); return cache; },
      async keys() { verifier('keys'); return ['coquille-v4', 'coquille-v5']; },
      async delete() { verifier('delete-cache'); return true; },
    },
    fetch: async (requete) => {
      appels.reseau++;
      return reseau ? reseau(requete) : reponse('module du reseau');
    },
  };
  vm.runInNewContext(worker, contexte);

  return {
    appels,
    stock,
    async fetch(url = moduleUrl, options = {}) {
      let promesse;
      const ecritures = [];
      evenements.get('fetch')({
        request: { url, method: 'GET', mode: 'cors', ...options },
        respondWith: (p) => { promesse = p; },
        waitUntil: (p) => ecritures.push(p),
      });
      const resultat = promesse ? await promesse : undefined;
      // Une ecriture rejetee non absorbee ferait echouer le test, meme si le
      // document a deja ete rendu au navigateur.
      await Promise.all(ecritures);
      return resultat;
    },
    async activer() {
      let promesse;
      evenements.get('activate')({ waitUntil: (p) => { promesse = p; } });
      await promesse;
    },
  };
}

for (const panne of ['open', 'match', 'delete', 'put']) {
  test(`un cache ${panne} en echec ne bloque pas un module disponible sur le reseau`, async () => {
    const contexte = demarrer({
      panne,
      entrees: panne === 'delete' ? [[moduleUrl, reponse('<html>perime</html>', 'text/html')]] : [],
    });
    const resultat = await contexte.fetch();
    assert.equal(await resultat.text(), 'module du reseau');
    assert.equal(contexte.appels.reseau, 1);
  });
}

test('un module valide en cache reste disponible sans reseau', async () => {
  const contexte = demarrer({ entrees: [[moduleUrl, reponse('module en cache')]] });
  assert.equal(await (await contexte.fetch()).text(), 'module en cache');
  assert.equal(contexte.appels.reseau, 0);
});

for (const [type, status] of [
  ['text/html', 200],
  ['application/xhtml+xml', 200],
  ['text/plain', 200],
  ['text/javascript', 503],
]) {
  test(`un faux module en cache (${type}, ${status}) est remplace par la reponse reseau`, async () => {
    const contexte = demarrer({ entrees: [[moduleUrl, reponse('invalide', type, status)]] });
    assert.equal(await (await contexte.fetch()).text(), 'module du reseau');
    assert.equal(contexte.appels.reseau, 1);
    assert.equal(contexte.appels.suppressions, 1);
    assert.equal(await contexte.stock.get(moduleUrl).text(), 'module du reseau');
  });
}

for (const [type, status] of [
  ['text/html', 200],
  ['application/xhtml+xml', 200],
  ['text/plain', 200],
  ['text/javascript', 404],
]) {
  test(`une reponse reseau invalide (${type}, ${status}) ne pollue pas le cache JS`, async () => {
    const contexte = demarrer({ reseau: () => reponse('indisponible', type, status) });
    const resultat = await contexte.fetch();
    assert.equal(resultat.status, status);
    assert.equal(contexte.appels.ecritures, 0);
    assert.equal(contexte.stock.has(moduleUrl), false);
  });
}

test('les types JavaScript avec parametres et la CSS valide sont conserves', async () => {
  for (const [url, type] of [
    [moduleUrl, 'Application/JavaScript; charset=utf-8'],
    [`${origine}/assets/style.css?version=5`, 'text/css; charset=utf-8'],
  ]) {
    const contexte = demarrer({ reseau: () => reponse('valide', type) });
    assert.equal(await (await contexte.fetch(url)).text(), 'valide');
    assert.equal(contexte.appels.ecritures, 1);
  }
});

test('une CSS avec un mauvais type est ignoree dans le cache et non memorisee', async () => {
  const url = `${origine}/assets/style.css`;
  const contexte = demarrer({
    entrees: [[url, reponse('invalide', 'text/plain')]],
    reseau: () => reponse('encore invalide', 'text/javascript'),
  });
  assert.equal(await (await contexte.fetch(url)).text(), 'encore invalide');
  assert.equal(contexte.appels.reseau, 1);
  assert.equal(contexte.appels.ecritures, 0);
  assert.equal(contexte.stock.has(url), false);
});

test('les donnees vivantes, autres origines, ecritures et controles de version contournent le cache', async () => {
  const contexte = demarrer({ panne: 'open' });
  for (const [url, options] of [
    [`${origine}/rest/v1/leads`, {}],
    [`${origine}/auth/v1/token`, {}],
    [`${origine}/functions/v1/web-push`, {}],
    ['https://exemple.supabase.co/rest/v1/leads', {}],
    ['https://exemple.com/module.js', {}],
    [moduleUrl, { method: 'POST' }],
    [`${origine}/index.html`, {}],
    [`${origine}/`, {}],
  ]) {
    assert.equal(await contexte.fetch(url, options), undefined);
  }
  assert.equal(contexte.appels.reseau, 0);
  assert.equal(contexte.appels.ecritures, 0);
});

for (const panne of ['open', 'put']) {
  test(`une navigation reseau reussie reste utilisable quand ${panne} echoue`, async () => {
    const contexte = demarrer({ panne, reseau: () => reponse('<html>version actuelle</html>', 'text/html') });
    const resultat = await contexte.fetch(`${origine}/settings`, { mode: 'navigate' });
    assert.equal(await resultat.text(), '<html>version actuelle</html>');
    assert.equal(contexte.appels.reseau, 1);
  });
}

test('une navigation conserve la page valide pour le demarrage hors connexion', async () => {
  const contexte = demarrer({ reseau: () => reponse('<html>version actuelle</html>', 'text/html; charset=utf-8') });
  await contexte.fetch(`${origine}/settings`, { mode: 'navigate' });
  assert.equal(await contexte.stock.get('/index.html').text(), '<html>version actuelle</html>');
});

test('une erreur HTTP de navigation ne remplace pas la derniere coquille valide', async () => {
  const contexte = demarrer({
    entrees: [['/index.html', reponse('<html>version valide</html>', 'text/html')]],
    reseau: () => reponse('<html>panne serveur</html>', 'text/html', 503),
  });
  const resultat = await contexte.fetch(`${origine}/settings`, { mode: 'navigate' });
  assert.equal(resultat.status, 503);
  assert.equal(contexte.appels.ecritures, 0);
  assert.equal(await contexte.stock.get('/index.html').text(), '<html>version valide</html>');
});

const horsConnexion = () => { throw new TypeError('Failed to fetch'); };

test('hors connexion, une navigation utilise la coquille valide', async () => {
  const contexte = demarrer({
    entrees: [['/index.html', reponse('<html>version en cache</html>', 'text/html')]],
    reseau: horsConnexion,
  });
  assert.equal(await (await contexte.fetch(`${origine}/settings`, { mode: 'navigate' })).text(), '<html>version en cache</html>');
});

for (const panne of [undefined, 'open', 'match']) {
  test(`hors connexion, le message reste lisible meme sans cache exploitable (${panne ?? 'vide'})`, async () => {
    const contexte = demarrer({ panne, reseau: horsConnexion });
    const resultat = await contexte.fetch(`${origine}/settings`, { mode: 'navigate' });
    assert.match(await resultat.text(), /Hors connexion/);
    assert.match(resultat.headers.get('Content-Type'), /text\/html/);
  });
}

test('hors connexion, une coquille invalide ne remplace pas le message de repli', async () => {
  const contexte = demarrer({
    entrees: [['/index.html', reponse('<html>panne serveur</html>', 'text/html', 503)]],
    reseau: horsConnexion,
  });
  assert.match(await (await contexte.fetch(`${origine}/settings`, { mode: 'navigate' })).text(), /Hors connexion/);
});

for (const panne of ['keys', 'delete-cache']) {
  test(`un nettoyage ${panne} en echec n'empeche pas l'activation du worker corrige`, async () => {
    const contexte = demarrer({ panne });
    await contexte.activer();
    assert.equal(contexte.appels.claim, 1);
  });
}
