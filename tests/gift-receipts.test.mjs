import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {receiptAnswer,validToken} from '../supabase/functions/gift-receipts/validation.mjs';
const hash='a'.repeat(64), answer={accept:true,document_sha256:hash,condition:'sealed',accessories:false,reservations:'',strokes:[[[0,0],[40,50],[100,200]]]};
test('requires explicit consent, same original, a real signature, and truthful optional fields',()=>{
  assert.equal(receiptAnswer(answer,hash).condition,'sealed');
  for(const patch of [{accept:false},{document_sha256:'b'.repeat(64)},{condition:'other'},{accessories:1},{reservations:'a'.repeat(501)},{strokes:[]},{strokes:[[[0,0],[1,1],[2,2]]]},{strokes:[[[0,0],[1001,10],[100,100]]]}])assert.throws(()=>receiptAnswer({...answer,...patch},hash));
  assert(validToken(hash));assert(!validToken(hash+'a'));assert(!validToken('bad'));
});
test('isolated gift endpoint, hashed private link, immutable signed record and CRM role restriction',()=>{
  const edge=readFileSync(new URL('../supabase/functions/gift-receipts/index.ts',import.meta.url),'utf8');
  const sql=readFileSync(new URL('../supabase/migrations/20270102105400_gift_receipt_packets.sql',import.meta.url),'utf8');
  const ui=readFileSync(new URL('../src/features/gift-receipts/gift-receipts.tsx',import.meta.url),'utf8');
  assert.match(sql,/enable row level security/i);assert.match(sql,/revoke all .* public, anon, authenticated/i);
  assert.match(edge,/eq\('token_hash',await tokenHash\(b.token\)\).is\('signed_at',null\).is\('revoked_at',null\).gt\('expires_at',now\)/);
  assert.match(edge,/profile.role!=='admin'/);
  assert.match(edge,/eq\('workspace_id',a.workspace\).eq\('lead_id',a.lead.id\)/);
  assert.match(ui,/\/signature-cadeau#/);assert.match(ui,/!opened\|\|!accept\|\|!strokes.length/);
});
