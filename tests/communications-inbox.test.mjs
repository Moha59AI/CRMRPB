import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { groupInbox, inboxQueryMatches, verifiedOnoffPhone, needsManualReview } from '../src/features/communications/inbox-model.ts';
const event = (id, patch={})=>({id,workspace_id:'test-workspace',contact_id:null,lead_id:null,provider:'onoff',type:'sms_inbound',direction:'inbound',status:'received',subject:'Onoff · SMS · 0610000001',created_at:'2027-01-01T10:00:00Z',...patch});
const contact = {id:'c',workspace_id:'test-workspace',first_name:'Jean',last_name:'Démo',phone:'06 10 00 00 01'};
const leads=[{id:'a',workspace_id:'test-workspace',contact_id:'c',vehicle_registration:'DEMO-001',onify_reference:'ONI-DEMO-1'},{id:'b',workspace_id:'test-workspace',contact_id:'c',vehicle_registration:'DEMO-002',onify_reference:'ONI-DEMO-2'}];
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
test('regroupe les liens confirmés et préserve plusieurs dossiers, sans fusionner les inconnus au carnet',()=>{
 const groups=groupInbox([event('1',{contact_id:'c',lead_id:'a'}),event('2',{lead_id:'b'}),event('3'),event('4',{subject:'Onoff · Appel manqué · Numéro masqué'}),event('5',{subject:'Onoff · Appel manqué · Numéro masqué'}),event('6',{workspace_id:'other'}),event('1',{contact_id:'c',lead_id:'a'})],[contact],leads,'test-workspace');
 assert.equal(groups.length,4);const known=groups.find(g=>g.contactId==='c');assert.equal(known.events.length,2);assert.deepEqual(new Set(known.leadIds),new Set(['a','b']));assert.ok(inboxQueryMatches(known,'jean demo'));assert.ok(inboxQueryMatches(known,'+33 6 10 00 00 01'));assert.ok(inboxQueryMatches(known,'DEMO002'));assert.ok(inboxQueryMatches(known,'ONI-DEMO-2'));
 assert.equal(groups.find(g=>g.key.includes(':number:')).contactId,null);
 assert.equal(groups.flatMap(g=>g.events).some(e=>e.id==='6'),false);
});
test('ne lit pas un numéro depuis le contenu libre ou un événement déclaré et n’ouvre pas un contact non visible',()=>{
 assert.equal(verifiedOnoffPhone(event('1',{provider:'manual_sms',content:'0610000001'})),null);
 assert.equal(verifiedOnoffPhone(event('1',{subject:'contacter 0610000001'})),null);
 const groups=groupInbox([event('2',{contact_id:'nonvisible',lead_id:'a'})],[],leads,'test-workspace');
 assert.equal(groups[0].contactId,null);assert.deepEqual(groups[0].leadIds,[]);assert.ok(!groups[0].name.includes('Jean'));
});
test('les communications réelles entrantes à vérifier restent distinctes des traces déclarées',()=>{
 assert.equal(needsManualReview(event('1')),true);assert.equal(needsManualReview(event('2',{type:'call_missed',status:'missed'})),true);assert.equal(needsManualReview(event('3',{provider:'demo'})),false);assert.equal(needsManualReview(event('4',{direction:'outbound'})),false);assert.equal(needsManualReview(event('5',{type:'call_inbound',status:'answered'})),false);
});
test('les cas distincts sans lead ni contact ne sont jamais fusionnés par numéro',()=>{
 const groups=groupInbox([event('1',{case_id:'a'}),event('2',{case_id:'b'}),event('3',{case_id:'a'})],[],[],'test-workspace');
 assert.equal(groups.length,2);assert.equal(groups.find(g=>g.key.endsWith('case:a')).events.length,2);
});
test('la boîte est en lecture seule et ne suppose aucun traitement',async()=>{
 const source=await read('src/features/communications/inbox-service.ts');assert.match(source,/\.eq\('workspace_id',workspaceId\)/);assert.doesNotMatch(source,/\.insert\(|\.update\(|\.delete\(|read_at\s*:/);
 const view=await read('src/features/communications/communications-page.tsx');assert.match(view,/fullContent && <OnoffRecording communication=\{comm\}/);assert.match(view,/Conversations<\/Button>/);assert.match(view,/Journal<\/Button>/);
 const inbox=await read('src/features/communications/conversation-inbox.tsx');assert.match(inbox,/Leur traitement n’est pas mesuré ici/);
});
