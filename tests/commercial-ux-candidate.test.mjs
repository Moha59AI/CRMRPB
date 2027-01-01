import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const read=p=>readFileSync(p,'utf8');
const load=async path=>import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64'));
const {leadSearchFilter}=await load('src/features/leads/lead-search.ts');
const {nextDossierAction}=await load('src/features/dossier/next-action.ts');
test('search handles both orders of full name, formatted numbers and plate',()=>{
 const name=leadSearchFilter('  Jean Dupont  ');
 assert.match(name,/and\(first_name\.ilike\."%Jean%",last_name\.ilike\."%Dupont%"\)/);
 assert.match(name,/and\(first_name\.ilike\."%Dupont%",last_name\.ilike\."%Jean%"\)/);
 for (const number of ['06 12 34 56 78','+33 6 12 34 56 78','0033 6 12 34 56 78']) assert.ok(leadSearchFilter(number).includes('phone.ilike."%6%1%2%3%4%5%6%7%8%"'));
 assert.match(leadSearchFilter('AA-123-BB'),/vehicle_registration\.ilike\."%AA%123%BB%"/);
 assert.equal(leadSearchFilter('%"),(_'),null);
 const input=leadSearchFilter('a"),status.eq.converted');
 assert.doesNotMatch(input,/\),status\.eq\./);
});
test('earliest explicit date is picked; ignores done, canceled, invalid and non-commercial',()=>{
 const make=(title,due_at,status='pending',type='call')=>({id:title,title,due_at,status,type});
 const lead={next_action_at:'2027-01-03T09:00:00Z'};
 const tasks=[make('Done','2027-01-01T10:00:00Z','done'),make('Canceled','2027-01-01T10:00:00Z','cancelled'),make('Invalid','bad'),make('Other','2027-01-01T10:00:00Z','pending','other'),make('Relance pièces','2027-01-02T10:00:00Z','in_progress','document')];
 assert.equal(nextDossierAction(lead,tasks).label,'Relance pièces');
 assert.equal(nextDossierAction(lead,tasks.slice(0,4)).source,'lead');
 assert.equal(nextDossierAction({next_action_at:null},tasks.slice(0,4)),null);
});
test('manager uses shared authorised report; advisor and finance remain unchanged',()=>{
 const home=read('src/features/today/today-page.tsx');
 assert.match(home,/profile\?\.role === 'manager'[\s\S]*<CommercialControlContent[\s\S]*<CommercialDashboard/);
 assert.match(home,/accueil-finance/);
 assert.doesNotMatch(home,/accueil_commercial_facture/);
 const control=read('src/features/relances/commercial-control-service.ts');
 assert.match(control,/\.eq\('workspace_id',workspaceId\)/);
 assert.doesNotMatch(control,/\.update\(|\.insert\(/);
});
test('global search is visible only with leads path, redirects to existing scoped active search',()=>{
 const palette=read('src/components/CRMCommandPalette.tsx'),page=read('src/features/leads/leads-page.tsx');
 assert.match(palette,/cheminsDisponibles\.has\('\/leads'\)[\s\S]*rechercheDossier/);
 assert.match(page,/rechercheDossier[\s\S]*setVoirArchives\(false\)/);
});
test('action precedes notes, report is explicit and task creation is checked',()=>{
 const dossier=read('src/features/dossier/dossier-contenu.tsx'),modal=read('src/features/dossier/dossier-modal.tsx'),task=read('src/features/tasks/lead-tasks-panel.tsx');
 assert.ok(dossier.indexOf('<ProchaineAction') < dossier.indexOf('aria-label="Notes du dossier"'));
 assert.match(modal,/Confirmer le report/);
 assert.doesNotMatch(modal,/terminerRelance|Terminer la relance/);
 assert.match(modal,/brouillon\.estModifie \?/);
 assert.match(task,/!result\.task\?\.id/);
});
test('ouverture depuis contrôle conserve la page de fond, les tâches restent consultables',()=>{
 const control=read('src/features/relances/commercial-control-dialog.tsx');
 const task=read('src/features/tasks/lead-tasks-panel.tsx');
 const modal=read('src/features/dossier/dossier-modal.tsx');
 assert.match(control,/background: fondDepuis\(location\)/);
 assert.match(task,/voirToutes \? activeTasks : activeTasks\.slice\(0, 4\)/);
 assert.match(modal,/Reporter la relance du lead/);
 assert.match(task,/\['accueil-commercial'\]/);
});
test('les raccourcis de qualification ne capturent ni les champs, ni Entrée sur un bouton',()=>{
 const dialogue=read('src/features/relances/components/dialogue-resultat-appel.tsx');
 assert.match(dialogue,/closest\('input,textarea,select,\[contenteditable=true\]'\)/);
 assert.match(dialogue,/e\.key === 'Enter'[\s\S]*closest\('button'\)\) return/);
 const palette=read('src/components/CRMCommandPalette.tsx');
 assert.match(palette,/e\.key === 'Enter' \|\| e\.key === ' '\) e\.stopPropagation/);
});
