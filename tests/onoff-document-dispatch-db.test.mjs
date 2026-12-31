import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Static migration contracts. No live database, connection, phone or API key.
async function migration(file) {
  const sql = await readFile(new URL('../supabase/migrations/' + file + '.sql', import.meta.url), 'utf8');
  return sql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').replace(/\s*([,=])\s*/g, '$1').toLowerCase();
}
const gate = await migration('20261230211900_onoff_document_dispatch');
const receipt = await migration('20261230212000_onoff_document_receipt');
function segment(sql, left, right) {
  const start = sql.indexOf(left);
  const end = sql.indexOf(right, start + left.length);
  assert.ok(start >= 0 && end > start, 'missing or misplaced SQL section ' + left + ' ... ' + right);
  return sql.slice(start, end);
}
const preview = segment(gate, "if p_action='preview'", "elsif p_action='reserve'");
const reserve = segment(gate, "elsif p_action='reserve'", "elsif p_action='bind'");
const bind = segment(gate, "elsif p_action='bind'", 'end; $$');

test('dispatch storage and gate are service-only and never persist raw message or recipient', () => {
  const schema = segment(gate, 'create table public.onoff_document_dispatch', 'create index');
  assert.match(schema, /id uuid primary key/);
  assert.match(schema, /foreign key \(target_id,installation_id\) references public.onoff_contact_targets\(id,installation_id\)/);
  assert.doesNotMatch(schema, /\b(?:phone|p_phone|recipient|body|message|content|url|token|key_value|secret|payload)\b/);
  assert.ok(gate.includes('alter table public.onoff_document_dispatch enable row level security'));
  assert.ok(gate.includes('revoke all on public.onoff_document_dispatch from public,anon,authenticated'));
  assert.ok(gate.includes("security invoker set search_path=''"));
  assert.match(gate, /revoke all on function public\.onoff_document_gate\([^)]+\) from public,anon,authenticated/);
  assert.match(gate, /grant execute on function public\.onoff_document_gate\([^)]+\) to service_role/);
  assert.doesNotMatch(gate, /grant [^;]*\bto (?:anon|authenticated|public)\b/);
});

test('preview, reservation and binding share the workspace, line, recipient and opt-out checks', () => {
  const guards = segment(gate, 'select s.id', "if p_action='preview'");
  for (const criterion of [
    't.installation_id=s.id and t.enabled', 'a.installation_id=s.id and a.line=t.line',
    'u.workspace_id=s.workspace_id and u.id=p_actor', "s.owner_id=u.id and u.role='admin'",
    'a.user_id=u.id and u.role in', 'l.workspace_id=cfg.workspace_id and l.id=p_lead',
    'l.archived_at is null', 'c.id=l.contact_id and c.workspace_id=l.workspace_id',
    'c.unsubscribed is not true', 'client.phone is distinct from p_phone',
    'r.workspace_id=cfg.workspace_id and r.lead_id=client.id',
    'p_hash is distinct from req.token_hash', "req.status<>'open'", 'req.revoked_at is not null',
    'req.expires_at<=now_at',
  ]) assert.ok(guards.includes(criterion), criterion);
  assert.match(preview, /i.request_id=req.id and i.required and i.status not in \('validated','uploaded'\)/);
  assert.doesNotMatch(preview, /\b(insert|update|delete|token_hash|access_token|storage_path|first_name|last_name)\b/);
});

test('a concurrent click must serialize before testing the attempt, client and installation limits', () => {
  assert.ok(segment(gate, "if p_action='reserve'", "if p_action='preview'").includes('pg_advisory_xact_lock('));
  const guard = segment(reserve, 'if exists', 'insert into public.onoff_document_dispatch');
  for (const clause of [
    'd.id=p_attempt', 'd.installation_id=cfg.id', 'd.lead_id=p_lead',
    "d.state in ('dispatching','unknown','submitted')", 'd.token_hash=p_hash',
    "d.state in ('reserved','dispatching')", 'select count(*)', "'error','recent'",
  ]) assert.ok(guard.includes(clause), clause);
  assert.ok(reserve.includes('p_request is distinct from req.id'));
  assert.ok(reserve.includes("req.status='revoked' or req.revoked_at is not null"));
  assert.match(gate, /create unique index [^;]*on public.onoff_document_dispatch\(installation_id,token_hash\) where token_hash is not null/);
});

test('only the reserving user can bind a fresh hash once for the exact lead and target', () => {
  assert.ok(bind.includes('p_hash is not null'));
  assert.ok(bind.includes("token_hash=p_hash,state='dispatching'"));
  for (const field of ['d.id=p_attempt', 'd.installation_id=cfg.id', 'd.target_id=p_target',
    'd.actor_id=p_actor', 'd.lead_id=p_lead', "d.state='reserved'", 'd.created_at>now_at-interval']) {
    assert.ok(bind.includes(field), field);
  }
  assert.doesNotMatch(gate, /set state='confirmed'|insert into public.communications|update public.leads/);
});

test('a staff receipt requires the same sender, lead and token before recording and confirming', () => {
  const check = segment(receipt, 'if not exists ( select 1 from public.onoff_document_dispatch', 'insert into public.communications');
  const confirm = segment(receipt, "update public.onoff_document_dispatch d set state='confirmed'", 'update public.onoff_settings');
  for (const match of ['d.installation_id=p_installation', 'd.token_hash=p_token_hash', 'd.lead_id=v_lead',
    't.id=d.target_id', 't.line=p_line', "d.state in ('dispatching','submitted','unknown')", 'd.dispatch_at<=p_sent_at']) {
    assert.ok(check.includes(match), match);
    assert.ok(confirm.includes(match), match);
  }
  assert.ok(check.includes('s.id=p_installation and s.line=p_line'));
  assert.ok(check.includes('then return false'));
  assert.match(receipt, /on conflict \(workspace_id,provider,external_id\)[^;]+; if not found then return false; end if; update public.leads/);
});
