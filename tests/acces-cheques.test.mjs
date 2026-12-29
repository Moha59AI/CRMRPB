import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
const read = (file) => readFile(new URL('../' + file, import.meta.url), 'utf8');
const service = await read('src/features/cheques/acces-cheques.ts');
const { code } = await transform(service.replace(/^import .*?;\n/gm, ''), { loader:'ts', format:'esm' });
const { validerAccesCheque, CHEQUES_URL } = await import('data:text/javascript,' + encodeURIComponent(code));
const identite = {userId:'actor-fixture',workspaceId:'workspace-fixture'};
const data = {actor_id:identite.userId,workspace_id:identite.workspaceId};
test('seules les permissions ACL capture et finance de la vraie identité sont acceptées', () => {
  for (const permission of ['capture','finance']) {
    assert.equal(validerAccesCheque({...data,permission},identite),permission);
    assert.equal(validerAccesCheque({...data,permission,actor_id:'autre'},identite),null);
    assert.equal(validerAccesCheque({...data,permission,workspace_id:'autre'},identite),null);
  }
  for(const permission of ['admin','technician','manager','payment',null]) assert.equal(validerAccesCheque({...data,permission},identite),null);
  assert.equal(validerAccesCheque(null,identite),null);
});
test('le raccourci demande seulement cheque_access et ne fonctionne ni en test ni en impersonation', async () => {
  assert.equal(CHEQUES_URL,'/functions/crm-cheques/index.html');
  assert.match(service,/supabase\.rpc\('cheque_access'\)/);
  assert.doesNotMatch(service,/\.from\(|cheque_list|cheque_index|cheque_reject|\.insert\(|\.update\(/);
  assert.match(service,/!impersonation/);
  assert.match(service,/!actorProfile\.dans_zone_test && !profile\.dans_zone_test/);
  assert.match(service,/user\.id === actorProfile\.id && user\.id === profile\.id/);
  assert.match(service,/queryKey: \['cheque-access', userId, workspaceId\]/);
  assert.match(service,/enabled: autorise/);
  assert.match(service,/return autorise && query\.isSuccess/);
  assert.match(service,/if \(error\) return null/);
});
test('les menus utilisent le lien standalone et ne modifient pas les autres droits CRM', async () => {
  const layout = await read('src/layouts/app-layout.tsx');
  const nav = await read('src/components/BarreOnglets.tsx');
  const palette = await read('src/components/CRMCommandPalette.tsx');
  const permissions = await read('src/config/permissions.ts');
  assert.match(layout,/permissionCheques \? \[/);
  assert.match(layout,/if \(permissionCheques\) window\.location\.assign\(CHEQUES_URL\)/);
  assert.match(nav,/role === 'technician' && accesCheques && !dansZoneTest/);
  assert.match(nav,/href=\{CHEQUES_URL\}/);
  assert.match(palette,/cheminsDisponibles\.has\(path\)/);
  assert.match(permissions,/if \(role === 'technician'\) \{\n    return chemin === '\/calendar'/);
});
