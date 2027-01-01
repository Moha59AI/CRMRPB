import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
const read = p => readFile(new URL('../' + p, import.meta.url), 'utf8');
const page = await read('src/features/finance/financial-dashboard-page.tsx');
const period = await read('src/features/finance/financial-period.ts');
// Execute the actual dashboard calculations (not a reimplementation).
const viewSource = page.slice(page.indexOf('function buildView('));
const compiledView = await transform(period + '\n' + viewSource + '\nexport { buildView };', { loader: 'ts', format: 'esm' });
const { buildView } = await import('data:text/javascript,' + encodeURIComponent(compiledView.code));
const compiledModel = await transform(await read('src/features/finance/tiime-finance-model.ts'), { loader: 'ts', format: 'esm' });
const { summarizeTiime } = await import('data:text/javascript,' + encodeURIComponent(compiledModel.code));

const invoice = (id, status, amount_ttc, amount_paid = 0, extra = {}) => ({
  id, status, invoice_number: 'F-' + id, issue_date:'2026-12-10', due_date:'2026-12-12',
  amount_ttc, amount_ht: amount_ttc / 1.2, amount_paid, remaining_amount: amount_ttc - amount_paid,
  contact_id: id, insurance_amount:amount_ttc, franchise_amount:0, payment_data_complete:true, credit_data_complete:true,
  ...extra,
});
const credit = (status, amount_ttc) => ({ status, amount_ttc, issue_date:'2026-12-12', contact_id:'paid' });
const payment = (id, invoice_id, amount, payment_date) => ({ id, invoice_id, amount, payment_date, payment_method:'transfer' });
const selection = { period:'custom', start:'2026-12-01', end:'2026-12-31' };

test('Finance ne transforme plus brouillons/annulations en CA, créances ou règlements', () => {
  const data = {
    invoices: [
      invoice('paid','paid',120,120), // montant Onify connu, date bancaire inconnue
      invoice('sent','sent',240),
      invoice('draft','draft',480,40),
      invoice('cancelled','cancelled',960,50),
      invoice('source-partielle','sent',60,0,{ payment_data_complete:false, credit_data_complete:false, source_system:'reseau_glass' }),
      invoice('older','paid',12,12,{ issue_date:'2026-11-25' }),
      invoice('dated','paid',36,36,{ issue_date:'2026-11-25', payment_date:'2026-12-11' }),
    ],
    credits:[credit('Prêt',12), credit('Brouillon',24), credit('Annulé',48), credit(null,96)],
    payments:[
      payment('p1','older',12,'2026-12-14'),
      payment('p2','draft',40,'2026-12-15'),
      payment('p3','cancelled',50,'2026-12-16'),
    ],
    quotes:[],gifts:[],contacts:[],cases:[],insurers:[],supplierExpenses:[],profitability:[],
  };
  const view = buildView(data, selection);
  assert.equal(view.totals.invoiceCount,3);
  assert.equal(view.totals.billed,420);
  assert.equal(view.totals.netRevenue,408);
  assert.equal(view.totals.collected,120);
  assert.equal(view.totals.outstanding,240);
  assert.equal(view.totals.paymentUnknownCount,1);
  assert.equal(view.totals.creditUnknownCount,1);
  assert.equal(view.timeline.reduce((s,p)=>s+p.facture,0),view.totals.billed);
  assert.equal(view.timeline.reduce((s,p)=>s+p.avoirs,0),12);
  assert.equal(view.timeline.reduce((s,p)=>s+p.encaisse,0),48);
  assert.equal(view.timeline.find(p=>p.key==='2026-12-10').encaisse,0);
  assert.equal(view.timeline.find(p=>p.key==='2026-12-14').encaisse,12);
  assert.equal(view.timeline.find(p=>p.key==='2026-12-11').encaisse,36);
  assert.equal(view.invoiceRows.length,5,'le registre conserve brouillons et annulations');
  assert.equal(view.statuses.find(s=>s.id==='draft').count,1);
  assert.equal(view.quality.find(q=>q.label==='Factures encore en brouillon').count,1);
  assert.ok(!view.overdue.some(x=>['draft','cancelled'].includes(x.invoice.id)));
  assert.equal(view.aging.over60 + view.aging.days60 + view.aging.days30 + view.aging.upcoming,240);
  assert.equal(view.topCustomers.reduce((s,r)=>s+r.revenue,0),408);
  assert.equal(view.invoiceSources.reduce((s,r)=>s+r.amount,0),420);
});

const snapshot = (start,end,overrides={}) => ({
  period_start:start, period_end:end, imported_at:'2027-01-01T08:00:00Z',
  bank_received_ttc:120, bank_paid_ttc:100, bank_internal_received_ttc:20,
  bank_internal_paid_ttc:null, bank_receipts_verified:true, bank_outflows_verified:true,
  charge_breakdown:{ 'Publicité':{amount:12,basis:'HT'}, 'Salaires':{amount:55,basis:'net'} },
  charges_complete:false, ...overrides,
});

test('Les flux bancaires sont agrégés uniquement dans leur couverture réelle', () => {
  const december = snapshot('2026-12-01','2026-12-31');
  const summary = summarizeTiime([december], '2026-12-01', '2026-12-31');
  assert.equal(summary.received,120);
  assert.equal(summary.paid,100);
  assert.equal(summary.net,20);
  assert.equal(summary.internalReceived,20);
  assert.equal(summary.internalPaid,null);
  assert.equal(summary.fullRange,true);
  assert.equal(summary.chargesComplete,false);
  const partial = summarizeTiime([december], '2026-12-10','2026-12-31');
  assert.equal(partial.partialExcludedCount,1);
  assert.equal(partial.received,null,'pas de proratisation de la banque');
  assert.equal(partial.fullRange,false);
  assert.equal(summarizeTiime([december,december], '2026-12-01','2026-12-31').received,null,'pas de double compte');
  const incomplete = summarizeTiime([snapshot('2026-12-01','2026-12-19')], '2026-12-01','2026-12-31');
  assert.equal(incomplete.received,120);
  assert.equal(incomplete.fullRange,false);
});

test('Zéro documenté et données bancaires manquantes ne sont pas confondus', () => {
  const zero = snapshot('2026-12-01','2026-12-31',{bank_received_ttc:0,bank_paid_ttc:0,bank_internal_received_ttc:0});
  assert.equal(summarizeTiime([zero],'2026-12-01','2026-12-31').net,0);
  const absent = snapshot('2026-12-01','2026-12-31',{bank_receipts_verified:false,bank_paid_ttc:null,bank_outflows_verified:false});
  assert.equal(summarizeTiime([absent],'2026-12-01','2026-12-31').net,null);
  assert.equal(summarizeTiime([],'2026-12-01','2026-12-31').net,null);
});

test('Les charges ne mélangent pas HT, TTC, net salarial ou base inconnue', () => {
  const summary = summarizeTiime([
    snapshot('2026-11-01','2026-11-30'),
    snapshot('2026-12-01','2026-12-31',{charge_breakdown:{'Publicité':{amount:18,basis:'TTC'},'Salaires':{amount:70,basis:'net'},'Invalide':{amount:null,basis:'HT'}}}),
  ],'2026-11-01','2026-12-31');
  assert.equal(summary.fullRange,true);
  assert.equal(summary.chargeRows.length,3);
  assert.deepEqual(summary.chargeRows.filter(r=>r.category==='Publicité').map(r=>[r.amount,r.basis]),[[12,'HT'],[18,'TTC']]);
  assert.equal(summary.chargeRows.find(r=>r.category==='Salaires').amount,125);
});

test('Le nouveau panneau reste indépendant de la livraison des autres données Finance et réservé aux rôles autorisés', async () => {
  const view = await read('src/features/finance/tiime-finance-panel.tsx');
  assert.match(view, /queryKey: \['financial-tiime-periods', user\?\.id, profile\?\.id, profile\?\.role, profile\?\.workspace_id/);
  assert.match(view, /\['admin', 'accountant'\]\.includes\(profile\.role\)/);
  assert.match(view, /\.eq\('workspace_id', workspaceId\)/);
  assert.doesNotMatch(view,/\.(insert|update|delete|upsert|rpc)\(/);
  assert.match(page, /<TiimeFinancePanel mode="bank"/);
  assert.match(page, /<TiimeFinancePanel mode="charges"/);
  assert.match(page,/Résultat net : non calculable/);
});
