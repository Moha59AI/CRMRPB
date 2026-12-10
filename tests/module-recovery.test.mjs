import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../src/components/ErrorBoundary.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
});

function limiteErreur(error, { stockageIndisponible = false } = {}) {
  const module = { exports: {} };
  const session = new Map();
  let rechargements = 0;
  runInNewContext(outputText, {
    exports: module.exports,
    require: createRequire(import.meta.url),
    console: { error() {} },
    window: {
      location: { reload() { rechargements++; } },
      sessionStorage: {
        getItem(key) {
          if (stockageIndisponible) throw new Error('Storage unavailable');
          return session.get(key) ?? null;
        },
        setItem(key, value) { session.set(key, value); },
      },
    },
  });

  const limite = new module.exports.ErrorBoundary({ children: null });
  limite.state = { hasError: true, error };
  limite.setState = (state) => { limite.state = { ...limite.state, ...state }; };
  return { limite, rechargements: () => rechargements };
}

for (const message of [
  'Failed to fetch dynamically imported module: https://crm.relaisparebrise.fr/assets/settings-layout-C7jboIUL.js',
  'Importing a module script failed.',
  'error loading dynamically imported module',
  'Loading chunk 42 failed.',
  'ChunkLoadError',
]) {
  test(`Reessayer recharge reellement le module : ${message}`, () => {
    const { limite, rechargements } = limiteErreur(new TypeError(message));
    limite.reessayer();
    assert.equal(rechargements(), 1);
    assert.equal(limite.state.hasError, true);
  });
}

test('une erreur de rendu ordinaire se reessaie sans recharger le CRM', () => {
  const { limite, rechargements } = limiteErreur(new Error('Erreur de rendu'));
  limite.reessayer();
  assert.equal(rechargements(), 0);
  assert.equal(limite.state.hasError, false);
  assert.equal(limite.state.error, null);
});

test('le rechargement automatique reste borne et le nouvel essai manuel reste possible', () => {
  const erreur = new TypeError('Failed to fetch dynamically imported module: /assets/settings.js');
  const { limite, rechargements } = limiteErreur(erreur);
  limite.componentDidCatch(erreur, {});
  limite.componentDidCatch(erreur, {});
  assert.equal(rechargements(), 1);

  limite.reessayer();
  assert.equal(rechargements(), 2);
});

test('un stockage de session indisponible ne bloque pas le nouvel essai manuel', () => {
  const erreur = new TypeError('Failed to fetch dynamically imported module: /assets/settings.js');
  const { limite, rechargements } = limiteErreur(erreur, { stockageIndisponible: true });
  limite.componentDidCatch(erreur, {});
  assert.equal(rechargements(), 0);

  limite.reessayer();
  assert.equal(rechargements(), 1);
});
