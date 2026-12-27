import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const src = readFileSync('src/features/relances/commercial-control-model.ts','utf8');
const js = ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {buildCommercialControl,matchesControlFilter,canViewCommercialControl} = await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const now = new Date('2026-12-27T13:00:00Z');
const lead=(id,extra={})=>({id,affaire_id:'case-'+id,first_name:'Test',last_name:id,city:null,vehicle_make:null,vehicle_model:null,status:'new',assigned_user_id:null,next_action_at:null,duplicate_flagged:false,archived_at:null,arrive_le:'2026-12-26T10:00:00Z',...extra});
const task=(id,lead_id,extra={})=>({id,lead_id,type:'call',status:'pending',due_at:null,assigned_user_id:null,...extra});
const appt=(id,lead_id,extra={})=>({id,lead_id,affaire_id:null,type:'intervention',status:'scheduled',start_time:'2026-12-29T10:00:00Z',...extra});

test('exclut statuts terminés, archives, doublons et interventions existantes par lead ou affaire',()=>{
 const leads=[lead('1'),lead('2',{status:'lost'}),lead('3',{archived_at:'2026-12-01'}),lead('4',{duplicate_flagged:true}),lead('5'),lead('6'),lead('7'),lead('8'),lead('8')];
 const appointments=[appt('a','5'),appt('b',null,{affaire_id:'case-6',status:'completed'}),appt('c','7',{status:'cancelled'}),appt('d','8',{type:'call'})];
 const report=buildCommercialControl(leads,[],appointments,[],now);
 assert.deepEqual(report.rows.map(r=>r.lead.id).sort(),['1','7','8']);
 assert.equal(report.duplicateCount,1);assert.equal(report.interventionCount,2);assert.equal(report.counts.all,3);
});

test('utilise la première échéance explicite du lead ou d’une tâche commerciale non terminée',()=>{
 const leads=[lead('a',{next_action_at:'2026-12-29T10:00:00Z'}),lead('b'),lead('c'),lead('d'),lead('e'),lead('f'),lead('g')];
 const tasks=[
  task('1','a',{due_at:'2026-12-26T12:00:00Z',assigned_user_id:'u1'}),
  task('2','b',{due_at:'2026-12-27T15:00:00Z'}),
  task('3','c',{due_at:'2026-12-25T10:00:00Z',status:'done'}),
  task('4','d',{due_at:'2026-12-26T15:00:00Z',type:'other'}),
  task('5','e',{status:'in_progress'}),
  task('6','f',{due_at:'2026-12-30T15:00:00Z'}),
  task('6','f',{due_at:'2026-12-30T15:00:00Z'}),
  task('7','g',{due_at:'not a date'}),
 ];
 const report=buildCommercialControl(leads,tasks,[],[],now);
 const rows=Object.fromEntries(report.rows.map(r=>[r.lead.id,r]));
 assert.equal(rows.a.deadline,'overdue');assert.equal(rows.a.actionAt,'2026-12-26T12:00:00.000Z');assert.equal(rows.a.taskOwnerAssigned,true);
 assert.equal(rows.b.deadline,'today');assert.equal(rows.c.deadline,'missing');assert.equal(rows.c.pendingTasks,0);
 assert.equal(rows.d.deadline,'missing');assert.equal(rows.d.pendingTasks,0);
 assert.equal(rows.e.deadline,'missing');assert.equal(rows.e.pendingTasks,1);
 assert.equal(rows.f.deadline,'upcoming');assert.equal(rows.f.pendingTasks,1);assert.equal(rows.g.deadline,'missing');
 assert.equal(report.counts.overdue,1);assert.equal(report.counts.today,1);assert.equal(report.counts.missing,4);
 assert.equal(report.counts.all,7);
});

test('compte chaque fiche une seule fois dans les priorités, indépendamment des catégories superposées',()=>{
 const leads=[lead('a'),lead('b',{assigned_user_id:'u1',next_action_at:'2026-12-29T10:00:00Z'}),lead('c',{assigned_user_id:'u1',next_action_at:'2026-12-26T10:00:00Z'})];
 const r=buildCommercialControl(leads,[],[],[{id:'u1',first_name:'Conseiller',last_name:'Test'}],now);
 assert.equal(r.counts.all,3);assert.equal(r.counts.issues,2);assert.equal(r.counts.unassigned,1);assert.equal(r.counts.missing,1);assert.equal(r.counts.overdue,1);
 assert.deepEqual(r.rows.filter(row=>matchesControlFilter(row,'issues')).map(row=>row.lead.id),['c','a']);
 assert.equal(r.rows.find(row=>row.lead.id==='b').ownerLabel,'Conseiller Test');
});

test('l’échéance aujourd’hui suit minuit de Paris et ne se confond pas avec le retard',()=>{
 const n=new Date('2026-12-27T23:00:00Z');
 const leads=[lead('a',{next_action_at:'2026-12-27T22:59:59Z'}),lead('b',{next_action_at:'2026-12-28T22:59:59Z'}),lead('c',{next_action_at:'2026-12-28T23:00:00Z'})];
 const r=buildCommercialControl(leads,[],[],[],n);
 assert.equal(r.rows.find(x=>x.lead.id==='a').deadline,'overdue');
 assert.equal(r.rows.find(x=>x.lead.id==='b').deadline,'today');
 assert.equal(r.rows.find(x=>x.lead.id==='c').deadline,'upcoming');
});

test('contrôle réservé aux rôles de pilotage et service strictement en lecture seule',()=>{
 assert.ok(canViewCommercialControl('admin'));assert.ok(canViewCommercialControl('manager'));
 for (const role of ['advisor','accountant','technician',null]) assert.equal(canViewCommercialControl(role),false);
 const service=readFileSync('src/features/relances/commercial-control-service.ts','utf8');
 assert.doesNotMatch(service,/\.(insert|update|delete|upsert|rpc)\s*\(/);
 assert.equal((service.match(/\.eq\('workspace_id',workspaceId\)/g)||[]).length,5);
 assert.match(service,/\.is\('archived_at',null\)/);
 assert.match(service,/\.range\(from,to\)/);
});
