import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answersFor, clean, normalizedPhone, sameClient } from '../supabase/functions/claim-declarations/validation.mjs';
const date='2026-12-19';
const entries=[{id:'one',place:'A1, borne 120',date,time:'11:05',strokes:[[[0,0],[40,60],[120,180]]],accept:true},{id:'two',place:'A23',date:'2026-12-17',time:'19:15',strokes:[[[15,20],[93,50],[400,400]]],accept:true}];
const cases=[{id:'one'},{id:'two'}];
test('requires a separate declaration and signature for both cars',()=>{
  assert.deepEqual(answersFor(entries,cases,date).map(x=>[x.id,x.place,x.date,x.time]),[['one','A1, borne 120',date,'11:05'],['two','A23','2026-12-17','19:15']]);
  assert.throws(()=>answersFor([entries[0],entries[0]],cases,date));
  assert.throws(()=>answersFor(entries.slice(1),cases,date));
  assert.throws(()=>answersFor([entries[0],{...entries[1],id:'foreign'}],cases,date));
});
test('rejects invalid date, time, empty consent and forged signature shape',()=>{
  for(const entry of [{date:'2026-02-29'},{date:'2026-12-20'},{time:'24:00'},{place:' '},{accept:false},{strokes:[[[2,2],[2,2],[2,2]]]},{strokes:[[[0,0],[50,400],[1001,8]]]},{strokes:[[[0,0],[10,10],[4.3,50]]]}]){
    assert.throws(()=>answersFor([entries[0],{...entries[1],...entry}],cases,date));
  }
});
test('matches same contact or exact normalized name and number, not by phone alone',()=>{
  const a={ first_name:'Paul',last_name:'Martin',phone:'06 12 34 56 78' };
  const b={ first_name:'paul',last_name:'MARTIN',phone:'+33 (0)6 12 34 56 78' };
  assert.equal(normalizedPhone(b.phone),null);
  assert(sameClient(a,{...b,phone:'+33 6 12 34 56 78'}));
  assert(!sameClient(a,{...a,last_name:'Autre'}));
  assert(!sameClient(a,{...a,phone:null}));
  assert(sameClient({...a,contact_id:'c'},{contact_id:'c'}));
  assert.equal(clean('  projection\u0000 de gravillon ',80),'projection  de gravillon');
});
test('uses a fragment link, private RLS and one conditional signature update',()=>{
  const app=readFileSync(new URL('../src/features/claim-declarations/claim-declarations.tsx',import.meta.url),'utf8');
  const edge=readFileSync(new URL('../supabase/functions/claim-declarations/index.ts',import.meta.url),'utf8');
  const sql=readFileSync(new URL('../supabase/migrations/20261219110000_claim_declaration_packets.sql',import.meta.url),'utf8');
  assert.match(app,/\/declaration#/);
  assert.match(sql,/enable row level security/i);
  assert.match(sql,/revoke all .* anon, authenticated/i);
  assert.match(edge,/eq\('token_hash',await hash\(b.token\)\).is\('signed_at',null\).is\('revoked_at',null\).gt\('expires_at',now\)/);
  assert.match(edge,/data.role !== 'admin'/);
});
