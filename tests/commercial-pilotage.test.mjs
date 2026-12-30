import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const service = readFileSync('src/features/commercial-pilotage/commercial-pilotage-service.ts','utf8');
const js = ts.transpileModule(service.replace("import { supabase } from '@/lib/supabase';","const supabase = {};"),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {aggregatePilotage,pilotagePeriodStart} = await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const row = (id,type,provider,status) => ({id,lead_id:'test',type,provider,status});
test('les compteurs dédupliquent les lancements et les résultats liés, jamais les événements démo ou inconnus',()=>{
  const rows = [
    row('a','call_outbound','manual_call','pending'),row('a','call_outbound','manual_call','pending'),
    row('b','call_outbound','manual_call','pending'),
    row('c','call_outbound','demo','answered'),row('d','sms_outbound','manual_sms','sent'),
    row('d','sms_outbound','manual_sms','sent'),
    row('e','sms_outbound','demo','sent'),row('f','call_inbound','provider','answered'),
  ];
  assert.deepEqual(aggregatePilotage(rows,[{entity_id:'a'},{entity_id:'a'},{entity_id:'x'},{entity_id:'d'}]),
    {launched:2,results:1,sms:1,inbound:null});
});
test('Onoff compte les appels distincts, même sans fiche, indépendamment des clics et des SMS',()=>{
  const rows = [
    row('a','call_outbound','manual_call','pending'),
    {...row('b','call_outbound','onoff','answered'),duration_seconds:76},
    {...row('b','call_outbound','onoff','answered'),duration_seconds:76},
    row('c','call_outbound','onoff','cancelled'),
    {...row('d','call_inbound','onoff','answered'),lead_id:null,duration_seconds:4},
    row('e','call_missed','onoff','missed'),
    row('f','sms_outbound','onoff','sent'),
    row('g','call_outbound','demo','answered'),
    row('h','voicemail','onoff','received'),
  ];
  assert.deepEqual(aggregatePilotage(rows,[{entity_id:'a'},{entity_id:'b'}]), {
    launched:1, results:1, sms:0, inbound:{received:2,answered:1,missed:1},
    outbound:{placed:2,answered:1}, talkSeconds:80,
  });
});
test('Onoff distingue une durée manquante, un appel sans réponse et une période sans appels',()=>{
  assert.equal(aggregatePilotage([row('a','call_outbound','onoff','answered')],[]).talkSeconds,null);
  const missed = aggregatePilotage([row('b','call_missed','onoff','missed')],[]);
  assert.equal(missed.talkSeconds,0);
  assert.deepEqual(missed.outbound,{placed:0,answered:0});
  assert.equal(aggregatePilotage([row('c','sms_inbound','onoff','received')],[]).inbound,null);
});
test('période commerciale utilise minuit Paris, lundi début semaine, et heure d’été',()=>{
  const now=new Date('2026-12-27T23:30:00Z');
  assert.equal(pilotagePeriodStart('today',now),'2026-12-27T23:00:00.000Z');
  assert.equal(pilotagePeriodStart('week',now),'2026-12-27T23:00:00.000Z');
  assert.equal(pilotagePeriodStart('month',now),'2026-11-30T23:00:00.000Z');
  assert.equal(pilotagePeriodStart('today',new Date('2027-07-14T12:00:00Z')),'2027-07-13T22:00:00.000Z');
  assert.equal(pilotagePeriodStart('today',new Date('2027-03-28T12:00:00Z')),'2027-03-27T23:00:00.000Z');
});
test('données du tableau limitées au workspace et lecture seule',()=>{
  assert.doesNotMatch(service,/\.(insert|update|delete|upsert|rpc)\s*\(/);
  assert.match(service,/\.eq\('workspace_id', workspaceId\)/);
  assert.match(service,/\.eq\('action', 'call_result_declared'\)/);
  assert.match(service,/\.in\('entity_id', group\)/);
  assert.match(service,/inbound: null/);
});
test('la déclaration liée ne remplace pas le résultat métier ni ne déclenche un deuxième lancement',()=>{
  const result = readFileSync('src/services/relances-service.ts','utf8');
  assert.ok(result.indexOf("supabase.rpc('enregistrer_resultat_appel'") < result.indexOf("action: 'call_result_declared'"));
  assert.match(result,/entity_type: 'communication', entity_id: params.appelId/);
  assert.match(result,/if \(params.appelId && params.resultatLabel\)/);
  assert.match(result,/traceErreur = \(e as Error\).message/);
  for(const path of ['src/features/relances/relances-page.tsx','src/features/relances/components/session-relance.tsx']){
    const component=readFileSync(path,'utf8');
    assert.match(component,/=== 'appel' && trace\?\.leadId ===/);
    assert.match(component,/await trace.promise : null/);
  }
});
test('nouveau module accessible uniquement au pilotage administratif, ancien parcours préservé',()=>{
  const permissions=readFileSync('src/config/permissions.ts','utf8');
  assert.match(permissions,/['"]\/commercial['"]: \['admin', 'manager'\]/);
  const advisor=permissions.slice(permissions.indexOf('export const CHEMINS_CONSEILLER'), permissions.indexOf('export const CHEMINS_ZONE_TEST'));
  assert.doesNotMatch(advisor,/['"]\/commercial['"]/);
  const routes=readFileSync('src/app/app-routes.tsx','utf8');
  assert.match(routes,/<Route path="\/commercial"/);
  assert.match(routes,/<Route path="\/relances"/);
  assert.match(routes,/<Route path="\/today"/);
});
