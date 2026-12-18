import test from 'node:test';
import assert from 'node:assert/strict';
import {checkQuote,localQuoteDates} from '../supabase/functions/_shared/quote-pilot.ts';
const line = (options={})=>({designation:'Pose',description:'Réf. ABC',quantity:'2,10',price:'94,99',tax:'20',unit:'h',...options});
const draft = (options={})=>({title:'Pare-brise',date:'2026-12-18',validUntil:'2027-01-17',lines:[line()],...options});
test('uses Paris dates and thirty calendar days across midnight',()=>{
 assert.deepEqual(localQuoteDates(new Date('2026-12-17T23:10:00Z')),{date:'2026-12-18',validUntil:'2027-01-17'});
});
test('rounds each line to cents and preserves French quantity and price',()=>{
 const result=checkQuote(draft({lines:[line(),line({quantity:'1',unit:'u.',price:'25',designation:'Gel capteur'})]}));
 assert.deepEqual(result.totals,{ht:22448,vat:4490,ttc:26938});
 assert.equal(result.onify.lignes[0].quantite,2.1);
 assert.equal(result.onify.lignes[1].prix_unitaire_ht,25);
 assert.equal(result.onify.lignes[0].designation,'Pose');
});
test('rejects unknown prices, invalid dates and negative prices',()=>{
 for(const bad of [
  draft({lines:[line({price:''})]}),draft({lines:[line({price:'-5'})]}),
  draft({lines:[line({quantity:'0'})]}),draft({lines:[line({tax:'99'})]}),
  draft({date:'2026-02-31'}),draft({validUntil:'2026-01-01'}),draft({lines:[]}),
 ]) assert.throws(()=>checkQuote(bad));
});
test('does not forward caller supplied reserved fields, discounts or identifiers',()=>{
 const result=checkQuote(draft({contact_id:111,statut:'Envoyé',lines:[line({remise:100,case_id:22})]}));
 assert.equal(result.onify.contact_id,undefined);
 assert.equal(result.onify.statut,undefined);
 assert.equal(result.onify.lignes[0].remise,0);
 assert.equal(result.onify.lignes[0].case_id,undefined);
});
