import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = (file) => readFile(new URL('../' + file, import.meta.url), 'utf8');
const sql = await read('supabase/migrations/20261229121303_rappels_echeances_minute.sql');
const original = await read('supabase/migrations/20260909150000_workflow_alerts.sql');
const ui = await read('src/components/ClocheNotifications.tsx');
const service = await read('src/services/notifications-service.ts');

test('les rappels échus aujourd’hui ont un moteur minute séparé, sans modifier les anciens workflows', () => {
  const extractEngine = source => source.slice(source.indexOf('create or replace function public.executer_workflows_alertes('),
    source.indexOf('end;\n$$;', source.indexOf('create or replace function public.executer_workflows_alertes(')) + 'end;\n$$;'.length);
  const expected = extractEngine(original)
    .replace("      elsif v_key = 'task_overdue' then\n        for v_entity in", "      elsif v_key = 'task_overdue' then\n        -- Les échéances du jour ont leur propre sélection dédupliquée, également\n        -- exécutée chaque minute. Le traitement historique reste inchangé.\n        v_sent := v_sent + public.notifier_taches_echues_du_jour(v_workflow.id);\n        for v_entity in")
    .replace('            and t.due_at < now()', "            and t.due_at < (date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris')");
  assert.equal(extractEngine(sql), expected);
  assert.match(sql, /'rappels-echeances-minute',[\s\S]*?'\* \* \* \* \*'/);
  assert.doesNotMatch(sql, /cron\.unschedule\(['"]workflow-alerts/);
  assert.match(sql, /where jobname = 'rappels-echeances-minute'/);
});

test('la déduplication par tâche, échéance et destinataire précède la limite', () => {
  assert.match(sql, /t\.status in \('pending', 'in_progress'\)/);
  assert.match(sql, /t\.due_at >= v_debut_jour and t\.due_at <= v_now/);
  assert.match(sql, /date_trunc\('day', v_now at time zone 'Europe\/Paris'\) at time zone 'Europe\/Paris'/);
  assert.match(sql, /extract\(epoch from t\.due_at\)::text/);
  assert.match(sql, /non_notifiees as \([\s\S]*?not exists \([\s\S]*?n\.user_id = c\.user_id[\s\S]*?n\.dedup_key = c\.cle[\s\S]*?n\.created_at >= c\.due_at[\s\S]*?taches_limitees as \([\s\S]*?limit v_limit/);
  assert.match(sql, /on conflict do nothing/);
  assert.match(original, /notifications_workflow_dedup_unique[\s\S]*?workspace_id, user_id, dedup_key/);
  assert.match(sql, /case when n\.type in \('call', 'follow_up'\) then 0 else 1 end/);
  assert.doesNotMatch(sql, /update public\.(tasks|leads|appointments|invoices)|delete from public\.(tasks|leads|appointments|invoices)/i);
});

test('le destinataire est attribué au sein du workspace, sans nouveau droit public', () => {
  assert.match(sql, /l\.id = t\.lead_id and l\.workspace_id = t\.workspace_id/);
  assert.match(sql, /p\.workspace_id = t\.workspace_id/);
  assert.match(sql, /p\.id = coalesce\(t\.assigned_user_id, l\.assigned_user_id\)/);
  assert.match(sql, /coalesce\(t\.assigned_user_id, l\.assigned_user_id\) is null[\s\S]*?p\.role in \('admin', 'manager', 'advisor'\)/);
  assert.match(sql, /w\.id = p_workflow_id and w\.enabled/);
  assert.match(sql, /revoke all on function public\.notifier_taches_echues_du_jour\(uuid\) from public, anon, authenticated/);
  assert.match(sql, /revoke all on function public\.controler_rappels_du_jour\(\) from public, anon, authenticated/);
  assert.match(sql, /security definer\nset search_path = ''/);
  assert.doesNotMatch(sql, /create policy|alter policy|grant execute/i);
});

test('la cloche ouvre Toutes et relit le compteur et la liste, jamais en les marquant lus', () => {
  assert.match(ui, /onOpenChange=\{\(prochainEtat\) => \{\s*if \(prochainEtat\) \{[\s\S]*?setFiltre\('toutes'\);\s*recharger\(\);[\s\S]*?setOuvert\(prochainEtat\)/);
  const ouverture = ui.slice(ui.indexOf('onOpenChange={(prochainEtat)'),ui.indexOf('<PopoverTrigger'));
  assert.doesNotMatch(ouverture,/marquer|toutMarquer|read: true/);
  assert.match(ui,/refetchInterval: planningSeulement \? false : 30_000/);
  assert.match(ui,/refetchOnWindowFocus: true/);
  assert.match(ui,/Promise\.all\(\[rechargerNotifications\(\), rechargerCompteur\(\)\]\)/);
  assert.match(ui,/notification\.read \? 'text-muted-foreground' : 'font-semibold text-foreground'/);
});

test('la liste et le temps réel restent limités au profil effectif et au workspace', () => {
  assert.match(ui,/userId: profile\?\.id \?\? '', workspaceId: profile\?\.workspace_id \?\? ''/);
  assert.match(ui,/\['notifications', identite\.userId, identite\.workspaceId, planningSeulement\]/);
  assert.match(ui,/fetchNotifications\(identite, 50, planningSeulement\)/);
  assert.match(service,/\.eq\('user_id', identite\.userId\)\s*\.eq\('workspace_id', identite\.workspaceId\)/);
  assert.match(ui,/notification\.user_id !== identite\.userId \|\| notification\.workspace_id !== identite\.workspaceId/);
  assert.match(service,/rpc\('compter_notifications_non_lues'\)/);
  assert.doesNotMatch(service,/supabase\.auth\.getUser\(\)/);
});
