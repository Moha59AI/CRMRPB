import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
const read = file => readFile(new URL('../'+file,import.meta.url),'utf8');
const source = await read('src/features/leads/franchise.ts');
const {code}=await transform(source,{loader:'ts',format:'esm'});
const {lireFranchise,franchiseValide,franchiseEnCentimes}=await import('data:text/javascript,'+encodeURIComponent(code));
test('franchise en euros ou %, inconnue distincte de zéro, décimales françaises',()=>{
  assert.equal(lireFranchise('', 'euro'),null);
  assert.equal(lireFranchise(' ', 'percent'),null);
  assert.equal(lireFranchise('0','euro'),0);
  assert.equal(lireFranchise('0','percent'),0);
  assert.equal(lireFranchise('25,5','percent'),25.5);
  assert.equal(lireFranchise('100','percent'),100);
  assert.equal(lireFranchise('110','euro'),110);
  assert.equal(lireFranchise('100.01','percent'),undefined);
  assert.equal(lireFranchise('-1','euro'),undefined);
  assert.equal(lireFranchise('NaN','percent'),undefined);
  assert.equal(lireFranchise('10.123','percent'),undefined);
  assert.equal(lireFranchise('1e2','euro'),undefined);
  assert.equal(lireFranchise('99999999.99','euro'),99999999.99);
  assert.equal(lireFranchise('100000000','euro'),undefined);
  assert.equal(franchiseValide(110,'percent'),false);
});
test('aucun euro inventé sans unité et sans base TTC confirmée',()=>{
  assert.equal(franchiseEnCentimes(null,null),null);
  assert.equal(franchiseEnCentimes(25,null,100000),null);
  assert.equal(franchiseEnCentimes(25,'percent'),null);
  assert.equal(franchiseEnCentimes(25,'percent',0),null);
  assert.equal(franchiseEnCentimes(25,'percent',100000),25000);
  assert.equal(franchiseEnCentimes(15,'percent',100000),15000);
  assert.equal(franchiseEnCentimes(25.55,'percent',100001),25550);
  assert.equal(franchiseEnCentimes(101,'percent',100000),null);
  assert.equal(franchiseEnCentimes(110,'euro'),11000);
  assert.equal(franchiseEnCentimes(0,'euro'),0);
});
test('résumé et qualification partagent le sélecteur, enregistrent valeur et unité, sans écrire facture',async()=>{
  const [overview,qualification,input,cases,gift]=await Promise.all([
    'src/features/dossier/lead-overview-summary.tsx','src/features/leads/lead-qualification.tsx',
    'src/features/leads/franchise-input.tsx','src/features/cases/cases-page.tsx',
    'src/features/dossier/gift-guide-dialog.tsx',
  ].map(read));
  for (const page of [overview,qualification]){
    assert.match(page,/<FranchiseInput/);
    assert.match(page,/amount=\{lead.franchise_amount\} unit=\{lead.franchise_type\}/);
    assert.match(page,/onChange=\{\(franchise_amount, franchise_type\) => onUpdate\(\{ franchise_amount, franchise_type \}\)\}/);
  }
  assert.match(input,/<Label htmlFor=\{id\}>Franchise<\/Label>/);
  assert.match(input,/aria-label="Unité de la franchise"/);
  assert.doesNotMatch(input,/reste à charge/i);
  assert.match(input,/option value="euro">€/);
  assert.match(input,/option value="percent">%/);
  assert.match(input,/onChange\(valeur, valeur == null \? null : unite\)/);
  assert.match(input,/base TTC confirmée/);
  assert.doesNotMatch(input,/baseSaisie|franchiseEnCentimes/);
  assert.doesNotMatch(input,/supabase|\.insert\(|\.update\(/);
  assert.match(cases,/lireFranchise\(form.franchiseAmount, form.franchiseType\)/);
  assert.match(cases,/franchise_type: franchiseAmount == null \? null : form.franchiseType/);
  assert.match(gift,/franchiseEnCentimes\(lead.franchise_amount, lead.franchise_type, ttc\)/);
});
