// Pass the path to the PGlite module as the first argument when installed
// outside the repository. No connection to Supabase or real customer data.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { PGlite } = await import(process.argv[2] ?? '@electric-sql/pglite');
const db = new PGlite();
const sql = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create table leads (
      id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
      affaire_id uuid, onify_case_id uuid, status text not null, archived_at timestamptz,
      next_action_at timestamptz, onify_synced_at timestamptz, contact_id uuid, updated_at timestamptz
    );
    create table appointments (
      id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
      affaire_id uuid, case_id uuid, lead_id uuid, type text, status text,
      start_time timestamptz, end_time timestamptz
    );
    create table invoices (
      id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
      affaire_id uuid, case_id uuid, status text, amount_ttc numeric,
      amount_paid numeric, remaining_amount numeric
    );
    create table notes (workspace_id uuid, lead_id uuid, contact_id uuid, content text);
    create function noop() returns trigger language plpgsql as $$begin return new; end$$;
    create trigger appointments_avance_lead after insert on appointments for each row execute function noop();
    create trigger invoices_avance_lead after insert on invoices for each row execute function noop();

    -- Dossiers déjà déréglés avant l'installation.
    insert into leads(id,workspace_id,affaire_id,status)
    values
      ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010',null,'onify_processing'),
      ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','onify_processing'),
      ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','lost');
    insert into appointments(workspace_id,lead_id,type,status,start_time,end_time)
    values ('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','intervention','confirmed',now(),now()+interval '1 hour');
    insert into invoices(workspace_id,affaire_id,status,amount_ttc,amount_paid,remaining_amount)
    values ('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000020','sent',1200,0,1200);
  `);
  const migration = await sql('supabase/migrations/20261211093225_fiabiliser_etapes_commerciales.sql');
  await db.exec(migration);
  const stages = async () => (await db.query('select status from leads order by id')).rows.map((row) => row.status);
  assert.deepEqual(await stages(), ['onify_processing', 'onify_processing', 'lost']);

  // La reprise ponctuelle de production est volontairement séparée de la migration.
  // Ici, on reproduit son garde-fou avec deux identifiants fictifs contrôlés.
  const backfill = `
    with controles(id,origine,cible) as (values
      ('00000000-0000-0000-0000-000000000001'::uuid,'onify_processing','appointment_scheduled'),
      ('00000000-0000-0000-0000-000000000002'::uuid,'onify_processing','payment_pending')
    )
    update leads l set status=c.cible
    from controles c
    where l.id=c.id and l.status=c.origine and l.archived_at is null
      and public.etape_commerciale_depuis_pieces(
        l.workspace_id,l.id,l.affaire_id,l.onify_case_id
      )=c.cible;
  `;
  await db.exec(backfill);
  assert.deepEqual(await stages(), ['appointment_scheduled', 'payment_pending', 'lost']);

  const [repeat] = await db.exec(backfill);
  assert.equal(repeat.affectedRows, 0, 'Relancer la reprise ne change aucune fiche');

  await db.exec(await sql('supabase/tests/etapes_commerciales.sql'));
  console.log('Étapes commerciales : reprise idempotente et transitions SQL vérifiées.');
} finally {
  await db.close();
}
