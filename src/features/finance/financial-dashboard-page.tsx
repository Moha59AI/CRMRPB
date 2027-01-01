import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle, ArrowDownRight, ArrowUpRight, CalendarClock, CalendarDays, ChevronDown, ChevronLeft, ChevronRight,
  CheckCircle2, CircleDollarSign, Download, FileCheck2, Gift, Landmark,
  ListChecks, Loader2, Receipt, RefreshCw, Scale, ShieldCheck, TrendingUp,
  ShoppingCart, TriangleAlert, UsersRound, WalletCards,
} from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from 'recharts';
import { PageHeader } from '@/components/PageHeader';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Progress } from '@/components/ui/progress';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { Invoice, OnifyCreditNote } from '@/types';
import { AccountingConsolidatedSection } from './accounting-consolidated-section';
import { TiimeFinancePanel } from './tiime-finance-panel';
import { fetchFinancialDashboardData, type FinancialDashboardData } from './financial-dashboard-service';

import { calendarDaysBetween, calendarKey, calendarUnitForPeriod, displayCalendarDate, financialCalendarDate, financialPeriodTitle, inFinancialRange, navigateFinancialPeriod, periodLabels, periodRange, validCustomPeriod, type DateRange, type FinanceCalendarUnit, type FinancialPeriod, type FinancialSelection } from './financial-period';

interface FinancialTotals {
  amountHt: number;
  vat: number;
  billed: number;
  credits: number;
  creditsHt: number;
  draftCredits: number;
  netRevenue: number;
  netRevenueHt: number;
  collected: number;
  outstanding: number;
  paymentTrackedBilled: number;
  paymentUnknownCount: number;
  paymentUnknownBilled: number;
  creditUnknownCount: number;
  creditUnknownBilled: number;
  margin: number;
  supplierPurchasesHt: number;
  supplierPurchasesTtc: number;
  supplierPurchaseDocuments: number;
  supplierProvisionalHt: number;
  supplierFinalHt: number;
  supplierCardTtc: number;
  supplierOutstandingTtc: number;
  supplierReviewCount: number;
  gifts: number;
  invoiceCount: number;
  overdueCount: number;
  overdueAmount: number;
  acceptedQuotes: number;
  quoteCount: number;
  acceptedQuoteAmount: number;
  insurance: number;
  franchise: number;
}

interface TimelinePoint {
  key: string;
  label: string;
  facture: number;
  encaisse: number;
  avoirs: number;
}

const euro = new Intl.NumberFormat('fr-FR', {
  style: 'currency', currency: 'EUR', maximumFractionDigits: 0,
});
const integer = new Intl.NumberFormat('fr-FR');
const AUTO_REFRESH_MS = 30_000;

const chartConfig = {
  facture: { label: 'Facturé définitif', color: 'hsl(var(--primary))' },
  encaisse: { label: 'Règlements CRM datés', color: 'hsl(var(--done))' },
  avoirs: { label: 'Avoirs', color: 'hsl(var(--urgent))' },
} satisfies ChartConfig;

export function FinancialDashboardPage() {
  const queryClient = useQueryClient();
  const [selection, setSelection] = useState<FinancialSelection>({ period: 'month' });
  const [unit, setUnit] = useState<FinanceCalendarUnit>('month');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tab, setTab] = useState<FinanceTab>('summary');
  const [invoiceFilter, setInvoiceFilter] = useState<InvoiceFilter>('all');
  const currentRange = periodRange(selection);
  const today = calendarKey(financialCalendarDate(new Date())!);
  const [customStart, setCustomStart] = useState(today);
  const [customEnd, setCustomEnd] = useState(today);
  const customValid = validCustomPeriod(customStart, customEnd, today);
  function choosePeriod(value: Exclude<FinancialPeriod, 'custom'>) {
    setSelection({ period: value });
    setUnit(calendarUnitForPeriod(value));
    setPickerOpen(false);
  }
  function changePeriod(direction: -1 | 1) {
    const next = navigateFinancialPeriod(selection, unit, direction);
    if (next) setSelection(next);
  }
  function openPicker(open: boolean) {
    if (open) {
      setCustomStart(calendarKey(currentRange.start ?? currentRange.end));
      setCustomEnd(calendarKey(currentRange.end));
    }
    setPickerOpen(open);
  }
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['financial-dashboard'],
    queryFn: fetchFinancialDashboardData,
    refetchInterval: AUTO_REFRESH_MS,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
  });

  const view = useMemo(() => data ? buildView(data, selection) : null, [data, selection]);

  return (
    <>
      <PageHeader
        title="Finance"
        description="Ton activité, ta trésorerie et ta rentabilité en un coup d’œil."
        compactMobile
        action={
          <div className="flex items-center gap-2">
            <Button variant="outline" aria-label="Exporter" className="rounded-xl px-3" onClick={() => view && exportFinancialCsv(view)} disabled={!view}>
              <Download className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">Exporter</span>
            </Button>
            <Button variant="outline" size="icon" className="rounded-xl" onClick={() => { void refetch(); void queryClient.invalidateQueries({ queryKey: ['financial-tiime-periods'] }); }} disabled={isFetching} aria-label="Actualiser">
              <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
            </Button>
          </div>
        }
      />

      <div className="min-w-0 flex-1 overflow-y-auto scrollbar-thin">
        <div className="gutter-x mx-auto max-w-[1500px] space-y-4 pb-8 pt-3 sm:space-y-5 sm:pt-5">
          <Card className="rounded-2xl border-border bg-card p-2.5 sm:p-3">
            <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex min-w-0 items-stretch gap-2">
                <Button variant="outline" size="icon" aria-label="Période précédente" className="h-12 w-10 shrink-0 rounded-xl sm:w-12" disabled={!navigateFinancialPeriod(selection, unit, -1)} onClick={() => changePeriod(-1)}><ChevronLeft className="h-5 w-5" /></Button>
                <Dialog open={pickerOpen} onOpenChange={openPicker}>
                  <DialogTrigger asChild>
                    <Button variant="outline" aria-label="Choisir la période" className="h-12 min-w-0 flex-1 justify-between gap-2 rounded-xl px-2.5 text-left sm:min-w-[220px] sm:px-4">
                      <CalendarDays className="h-5 w-5 shrink-0" />
                      <span className="min-w-0 text-center"><span className="block truncate text-sm font-bold sm:text-base">{financialPeriodTitle(selection, unit)}</span><span className="block text-[10px] font-normal text-muted-foreground sm:text-xs" aria-live="polite">{currentRange.start ? `${displayCalendarDate(currentRange.start).slice(0, 5)} au ${displayCalendarDate(currentRange.end)}` : `Jusqu’au ${displayCalendarDate(currentRange.end)}`}</span></span>
                      <ChevronDown className="h-4 w-4 shrink-0" />
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader><DialogTitle>Choisir une période</DialogTitle><DialogDescription>Filtre les factures et documents sur les dates choisies.</DialogDescription></DialogHeader>
                    <div className="grid grid-cols-2 gap-2">
                      {(Object.entries(periodLabels) as Array<[FinancialPeriod, string]>).filter(([value]) => value !== 'custom').map(([value, label]) => (
                        <Button variant="outline" key={value} className={cn('h-auto min-h-11 whitespace-normal rounded-xl px-2 py-2 text-left text-xs sm:text-sm', selection.period === value && 'border-primary bg-primary/10 text-primary')} onClick={() => value !== 'custom' && choosePeriod(value)}>{label}</Button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="min-w-0 space-y-1 text-sm font-medium" htmlFor="finance-start">Début<Input id="finance-start" type="date" lang="fr-FR" value={customStart} max={customEnd || today} onChange={(e) => setCustomStart(e.target.value)} className="min-w-0" /></label>
                      <label className="min-w-0 space-y-1 text-sm font-medium" htmlFor="finance-end">Fin<Input id="finance-end" type="date" lang="fr-FR" value={customEnd} min={customStart} max={today} onChange={(e) => setCustomEnd(e.target.value)} className="min-w-0" /></label>
                    </div>
                    {!customValid && <p role="alert" className="text-xs text-urgent">Choisis deux dates valides, dans l’ordre et au plus tard aujourd’hui.</p>}
                    <Button className="h-12 rounded-xl" disabled={!customValid} onClick={() => { setSelection({ period: 'custom', start: customStart, end: customEnd }); setUnit('custom'); setPickerOpen(false); }}>Appliquer la période</Button>
                  </DialogContent>
                </Dialog>
                <Button variant="outline" size="icon" aria-label="Période suivante" className="h-12 w-10 shrink-0 rounded-xl sm:w-12" disabled={!navigateFinancialPeriod(selection, unit, 1)} onClick={() => changePeriod(1)}><ChevronRight className="h-5 w-5" /></Button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {([['week', 'Semaine'], ['month', 'Mois'], ['quarter', 'Trimestre'], ['year', 'Année']] as const).map(([period, label]) => <Button key={period} variant="ghost" aria-pressed={unit === period} className={cn('h-10 rounded-xl px-1 text-xs sm:px-5 sm:text-sm', unit === period ? 'bg-accent text-accent-foreground font-bold' : 'text-muted-foreground')} onClick={() => choosePeriod(period)}>{label}</Button>)}
              </div>
            </div>
            <div className="mt-2 text-[10px] text-muted-foreground sm:text-xs">
              {currentRange.previousStart && currentRange.previousEnd && <span>Comparaison : {displayCalendarDate(currentRange.previousStart)} au {displayCalendarDate(currentRange.previousEnd)}. </span>}
              Les règlements synchronisés ne constituent pas un relevé bancaire.
            </div>
          </Card>

          <Tabs value={tab} onValueChange={(value) => { setTab(value as FinanceTab); if (value !== 'invoices') setInvoiceFilter('all'); }}>
            <TabsList aria-label="Sections Finance" className="grid h-auto w-full grid-cols-4 gap-1 rounded-none border-b border-border bg-transparent p-0">
              {([['summary','Synthèse'], ['cash','Trésorerie'], ['profit','Rentabilité'], ['invoices','Factures']] as const).map(([value,label]) => <TabsTrigger key={value} value={value} className="min-w-0 rounded-none border-b-2 border-transparent px-1 py-3 text-xs data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-primary data-[state=active]:shadow-none sm:text-sm">{label}</TabsTrigger>)}
            </TabsList>
            <TabsContent value={tab} className="mt-4 space-y-4 sm:space-y-5">
          {isLoading && <LoadingState />}
          {isError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Le tableau financier ne peut pas être chargé</AlertTitle>
              <AlertDescription className="flex items-center justify-between gap-4">
                <span>{error instanceof Error ? error.message : 'Erreur inconnue'}</span>
                <Button variant="outline" size="sm" className="rounded-full" onClick={() => void refetch()}>Réessayer</Button>
              </AlertDescription>
            </Alert>
          )}
          {view && <DashboardContent view={view} tab={tab} invoiceFilter={invoiceFilter} setInvoiceFilter={setInvoiceFilter} showOverdue={() => { setTab('invoices'); setInvoiceFilter('overdue'); }} />}
            </TabsContent>
          </Tabs>
          <details className="rounded-2xl border border-border bg-card p-4"><summary className="cursor-pointer text-sm font-semibold">Historique comptable consolidé · 08/09/2026</summary><p className="my-3 text-xs text-muted-foreground">Relevé historique figé, indépendant du filtre de période ci-dessus.</p><AccountingConsolidatedSection /></details>
        </div>
      </div>
    </>
  );
}

type FinanceTab = 'summary' | 'cash' | 'profit' | 'invoices';
type InvoiceFilter = 'all' | 'open' | 'overdue' | 'paid' | 'unknown' | 'draft' | 'cancelled';
function DashboardContent({ view, tab, invoiceFilter, setInvoiceFilter, showOverdue }: {
  view: ReturnType<typeof buildView>; tab: FinanceTab; invoiceFilter: InvoiceFilter;
  setInvoiceFilter: (filter: InvoiceFilter) => void; showOverdue: () => void;
}) {
  const {
    totals, previous, timeline, overdue, aging, collectionRate, quoteRate,
    estimatedDso, forecast, statuses, topCustomers, paymentMethods,
    insurerExposure, invoiceSources, quality,
  } = view;
  return (
    <>
      {(tab === 'summary' || tab === 'cash' || tab === 'profit') && <section className="space-y-3">
        <SectionHeading title="Vue d’ensemble" detail={`${integer.format(totals.invoiceCount)} factures`} />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-[1.3fr_1fr_1fr]">
          <Card className="col-span-2 min-w-0 rounded-2xl border-transparent bg-[#183a30] p-4 text-white shadow-sm sm:p-5 xl:col-span-1">
            <div className="flex items-start justify-between gap-2"><p className="text-sm text-[#d3e7dd]">{totals.creditUnknownCount ? 'CA net facturé connu TTC' : 'CA net facturé TTC'}</p><span className="shrink-0 rounded-md bg-white/10 px-2 py-1 text-[10px]">HT &amp; TTC</span></div>
            <p className="mt-3 break-words text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">{euro.format(totals.netRevenue)}</p>
            <p className="mt-1 text-sm text-[#d3e7dd]">{euro.format(totals.netRevenueHt)} HT net</p>
            <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-white/20 pt-3 text-xs"><span>Facturation brute <b>{euro.format(totals.billed)}</b></span><span>Avoirs connus <b>{euro.format(totals.credits)}</b></span></div>
          </Card>
          <Card className="min-w-0 rounded-2xl p-3 sm:p-5">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground sm:text-sm"><Landmark className="h-4 w-4 shrink-0" />Encaissé connu</p>
            <p className="mt-3 break-words text-xl font-bold tracking-tight tabular-nums sm:text-3xl">{euro.format(totals.collected)}</p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">Règlements synchronisés des factures définitives de la période</p>
            <Progress value={Math.max(0, Math.min(100, collectionRate))} className="mt-4 h-2" />
            <div className="mt-2 flex flex-wrap justify-between gap-1 text-[11px] text-muted-foreground"><span>Recouvrement</span><b>{formatPercent(collectionRate)}</b></div>
          </Card>
          <Card className="min-w-0 rounded-2xl p-3 sm:p-5">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground sm:text-sm"><Receipt className="h-4 w-4 shrink-0" />Reste à encaisser connu</p>
            <p className="mt-3 break-words text-xl font-bold tracking-tight tabular-nums text-urgent sm:text-3xl">{euro.format(totals.outstanding)}</p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">{euro.format(totals.overdueAmount)} en retard · hors sources à rapprocher</p>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-urgent" style={{ width: `${Math.max(0, Math.min(100, ratio(totals.overdueAmount, totals.outstanding)))}%` }} /></div>
            <div className="mt-2 flex flex-wrap justify-between gap-1 text-[11px] text-muted-foreground"><span>Part échue</span><b>{formatPercent(ratio(totals.overdueAmount, totals.outstanding))}</b></div>
          </Card>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard icon={Receipt} label="Factures" value={integer.format(totals.invoiceCount)} detail="Hors brouillons et annulations" trend={variation(totals.invoiceCount, previous?.invoiceCount)} />
          <MetricCard icon={Scale} label="Panier moyen facturé" value={euro.format(safeDivide(totals.billed, totals.invoiceCount))} detail="TTC / facture brute" trend={variation(safeDivide(totals.billed, totals.invoiceCount), previous ? safeDivide(previous.billed, previous.invoiceCount) : undefined)} />
          <MetricCard icon={CircleDollarSign} label="TVA facturée" value={euro.format(totals.vat)} detail="Avant avoirs et déclaration fiscale" />
          <MetricCard icon={TrendingUp} label={totals.creditUnknownCount ? 'Marge brute provisoire HT' : 'Marge brute HT'} value={euro.format(totals.margin)} detail="CA net HT moins achats fournisseurs" trend={variation(totals.margin, previous?.margin)} tone={totals.margin >= 0 ? 'success' : 'danger'} />
        </div>
      </section>}

      {(totals.paymentUnknownCount > 0 || totals.creditUnknownCount > 0) && (
        <Alert className="border-due/30 bg-due-soft/35">
          <TriangleAlert className="h-4 w-4 text-due" />
          <AlertTitle>Réseau Glass inclus dans le chiffre d’affaires</AlertTitle>
          <AlertDescription>
            {integer.format(Math.max(totals.paymentUnknownCount, totals.creditUnknownCount))} facture(s), soit {euro.format(Math.max(totals.paymentUnknownBilled, totals.creditUnknownBilled))}, sont bien comptées dans le CA facturé.
            Leurs règlements et avoirs restent à rapprocher : ils ne sont donc pas ajoutés artificiellement aux impayés et la marge reste provisoire.
          </AlertDescription>
        </Alert>
      )}

      {(tab === 'summary' || tab === 'cash' || tab === 'invoices') && totals.overdueAmount > 0 && (
        <Alert className="border-urgent/30 bg-urgent-soft/40">
          <TriangleAlert className="h-4 w-4 text-urgent" />
          <AlertTitle>Encaissements à sécuriser</AlertTitle>
          <AlertDescription>
            {euro.format(totals.overdueAmount)} sont arrivés à échéance. <Button variant="outline" size="sm" className="ml-1 mt-1 rounded-lg" onClick={showOverdue}>Voir les impayés</Button>
          </AlertDescription>
        </Alert>
      )}

      {(tab === 'summary' || tab === 'profit') && (totals.supplierReviewCount > 0 || totals.supplierOutstandingTtc > 0) && (
        <Alert className="border-due/30 bg-due-soft/35">
          <ShoppingCart className="h-4 w-4 text-due" />
          <AlertTitle>Suivi des achats fournisseurs</AlertTitle>
          <AlertDescription>
            {euro.format(totals.supplierOutstandingTtc)} d’encours fournisseur identifié
            {totals.supplierCardTtc > 0 ? ` · ${euro.format(totals.supplierCardTtc)} d’achats par carte` : ''}
            {totals.supplierReviewCount > 0 ? ` · ${totals.supplierReviewCount} document(s) à contrôler` : ''}.
          </AlertDescription>
        </Alert>
      )}

      {(tab === 'summary' || tab === 'cash') && <section className="space-y-3">
        <SectionHeading title="Activité & trésorerie" detail="Période sélectionnée" />
        <TiimeFinancePanel mode="bank" range={view.range} />
      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <Card className="rounded-2xl border border-border p-4 sm:p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Facturation et encaissements</h2>
              <p className="mt-1 text-xs text-muted-foreground">Factures définitives, règlements CRM datés et avoirs sur la période</p>
            </div>
            <CircleDollarSign className="h-4 w-4 text-primary" />
          </div>
          <ChartContainer config={chartConfig} className="h-[300px] w-full aspect-auto">
            <ComposedChart data={timeline} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={20} />
              <YAxis tickLine={false} axisLine={false} width={56} tickFormatter={compactEuro} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="facture" fill="var(--color-facture)" radius={[4, 4, 0, 0]} animationDuration={700} />
              <Bar dataKey="avoirs" fill="var(--color-avoirs)" radius={[4, 4, 0, 0]} animationDuration={800} />
              <Line dataKey="encaisse" type="monotone" stroke="var(--color-encaisse)" strokeWidth={2.5} dot={false} animationDuration={900} />
            </ComposedChart>
          </ChartContainer>
          <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted-foreground"><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-primary" /> Facturé</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-done" /> Règlements CRM datés</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-urgent" /> Avoirs</span></div>
          <p className="mt-3 text-[11px] text-muted-foreground">Les règlements sans date connue restent visibles dans les totaux de factures mais ne sont pas imputés à une date inventée. Ce graphique n’est pas un relevé bancaire.</p>
        </Card>

        <Card className="rounded-2xl border border-border p-4 sm:p-5">
          <h2 className="text-sm font-semibold">État des créances</h2>
          <p className="mt-1 text-xs text-muted-foreground">Répartition du reste dû selon son ancienneté</p>
          <div className="mt-5 space-y-5">
            <ProgressRow label="Pas encore échu" value={aging.upcoming} total={totals.outstanding} color="bg-upcoming" />
            <ProgressRow label="Retard 1 à 30 jours" value={aging.days30} total={totals.outstanding} color="bg-due" />
            <ProgressRow label="Retard 31 à 60 jours" value={aging.days60} total={totals.outstanding} color="bg-urgent" />
            <ProgressRow label="Retard de plus de 60 jours" value={aging.over60} total={totals.outstanding} color="bg-destructive" />
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 border-t border-border pt-5">
            <MiniStat label="Couverture assurance" value={euro.format(totals.insurance)} />
            <MiniStat label="Franchises clients" value={euro.format(totals.franchise)} />
          </div>
        </Card>
      </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <ForecastCard forecast={forecast} total={totals.outstanding} />
          <BreakdownCard icon={Landmark} title="Origine des règlements" description="Moyens de règlement des factures définitives émises pendant la période (CRM, toutes dates)" rows={paymentMethods} empty="Les règlements sont consolidés dans les factures Onify, sans détail de moyen de paiement." />
        </div>
      </section>}
      {(tab === 'summary' || tab === 'profit') && <section className="space-y-3">
        <SectionHeading title="Rentabilité" detail="HT · coûts séparés" />
        <TiimeFinancePanel mode="charges" range={view.range} />
        <div className="grid gap-3 lg:grid-cols-2">
          <FinancialStatementCard totals={totals} />
          <Card className="rounded-2xl border-border p-4 sm:p-5">
            <h2 className="text-sm font-semibold">Offres et charges de fonctionnement</h2>
            <p className="mt-1 text-xs text-muted-foreground">Données disponibles dans le CRM</p>
            <div className="mt-5 space-y-4">
              <StatementRow label="Coût cadeaux enregistré" value={totals.gifts} tone="danger" />
              <StatementRow label="Achats fournisseurs TTC" value={totals.supplierPurchasesTtc} />
              <p className="rounded-xl bg-muted/50 p-3 text-xs leading-5 text-muted-foreground">Les charges Tiime sont présentées séparément. Les achats de vitrage, flux bancaires, cadeaux et avoirs ne sont pas déduits une deuxième fois sans rapprochement établi.</p>
              <p className="rounded-xl bg-accent p-3 text-sm font-semibold text-accent-foreground">Résultat net : non calculable avec les données disponibles.</p>
            </div>
          </Card>
        </div>
      <Alert className="border-primary/20 bg-primary/5">
        <Scale className="h-4 w-4 text-primary" />
        <AlertTitle>{totals.creditUnknownCount ? 'Marge brute provisoire calculée sur les données connues' : 'Marge brute calculée à partir des données réelles'}</AlertTitle>
        <AlertDescription>
          CA net HT connu moins achats fournisseurs HT. Ce montant n’est pas le bénéfice net : les charges Tiime, les variations de stock et autres corrections comptables ne sont pas encore rapprochées pour un résultat net fiable.
        </AlertDescription>
      </Alert>

      </section>}
      {(tab === 'summary' || tab === 'invoices') && <section className="space-y-3">
        <SectionHeading title="Factures & relances" detail={`${integer.format(view.invoiceRows.length)} facture(s)`} />
        <InvoiceList rows={view.invoiceRows} filter={invoiceFilter} setFilter={setInvoiceFilter} />
        <OverdueTable rows={overdue} />
        <div className="grid gap-3 sm:grid-cols-2">
          <InvoiceStatusCard statuses={statuses} total={totals.billed} />
          <DataQualityCard quality={quality} />
        </div>
      </section>}
      {(tab === 'summary' || tab === 'cash') && <section className="space-y-3">
        <SectionHeading title="Détails du pilotage" />
      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="rounded-2xl border border-border p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Performance des devis</h2>
              <p className="mt-1 text-xs text-muted-foreground">Transformation commerciale de la période</p>
            </div>
            <FileCheck2 className="h-4 w-4 text-primary" />
          </div>
          <div className="mt-6 flex items-end justify-between gap-4">
            <div>
              <p className="text-4xl font-semibold tabular-nums">{formatPercent(quoteRate)}</p>
              <p className="mt-1 text-xs text-muted-foreground">devis acceptés</p>
            </div>
            <Badge variant="secondary" className="rounded-full bg-done-soft text-done">
              <CheckCircle2 className="mr-1 h-3 w-3" />
              {integer.format(totals.acceptedQuotes)} / {integer.format(totals.quoteCount)}
            </Badge>
          </div>
          <Progress value={Math.min(100, quoteRate)} className="mt-5 h-2" />
          <div className="mt-6 border-t border-border pt-5">
            <MiniStat label="Montant des devis acceptés" value={euro.format(totals.acceptedQuoteAmount)} />
          </div>
        </Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
          <MetricCard icon={WalletCards} label="Délai d’encaissement estimé" value={`${integer.format(Math.round(estimatedDso))} jours`} detail="Calculé uniquement sur les règlements synchronisés" tone={estimatedDso > 45 ? 'danger' : 'neutral'} />
          <MetricCard icon={ShoppingCart} label="Achats fournisseurs" value={euro.format(totals.supplierPurchasesHt)} detail={`${euro.format(totals.supplierProvisionalHt)} engagés sur BL · ${euro.format(totals.supplierFinalHt)} finalisés`} />
          <MetricCard icon={Gift} label="Coût cadeaux" value={euro.format(totals.gifts)} detail={totals.draftCredits ? `${integer.format(totals.draftCredits)} avoir(s) non définitif(s) exclus` : 'Avoirs brouillons exclus'} />
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
        <TopCustomersTable rows={topCustomers} />
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-1">
          <BreakdownCard
            icon={Receipt}
            title="Origine du chiffre d’affaires"
            description="Factures TTC intégrées par système source"
            rows={invoiceSources}
            empty="Aucune facture n'est disponible sur cette période."
          />
          <BreakdownCard
            icon={ShieldCheck}
            title="Exposition par assureur"
            description="Montants assurance des factures rattachées à un dossier"
            rows={insurerExposure}
            empty="Aucun montant assurance n'est encore ventilé par compagnie."
          />
        </div>
      </div>
      </section>}
    </>
  );
}

function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-lg font-bold tracking-tight sm:text-xl">{title}</h2>{detail && <span className="text-xs text-muted-foreground">{detail}</span>}</div>;
}
function invoiceDisplayStatus(invoice: Invoice, now: Date): { label: string; tone: string } {
  if (invoice.status === 'cancelled') return { label: 'Annulée', tone: 'bg-muted text-muted-foreground' };
  if (invoice.status === 'draft') return { label: 'Brouillon', tone: 'bg-muted text-muted-foreground' };
  if (!hasCompletePaymentData(invoice)) return { label: 'À rapprocher', tone: 'bg-due-soft text-due' };
  if (isOverdue(invoice, now)) return { label: 'En retard', tone: 'bg-urgent-soft text-urgent' };
  if (invoice.status === 'paid') return { label: 'Payée (CRM)', tone: 'bg-done-soft text-done' };
  if (invoice.status === 'partial') return { label: 'Partiel', tone: 'bg-due-soft text-due' };
  return { label: 'À encaisser', tone: 'bg-due-soft text-due' };
}
function InvoiceList({ rows, filter, setFilter }: { rows: ReturnType<typeof buildView>['invoiceRows']; filter: InvoiceFilter; setFilter: (value: InvoiceFilter) => void }) {
  const [limit, setLimit] = useState(8);
  const now = new Date();
  const filtered = rows.filter(({ invoice }) => {
    switch (filter) {
      case 'overdue': return isOverdue(invoice, now);
      case 'open': return isDefinitiveInvoice(invoice) && outstandingAmount(invoice) > 0;
      case 'paid': return invoice.status === 'paid' && hasCompletePaymentData(invoice);
      case 'unknown': return isDefinitiveInvoice(invoice) && !hasCompletePaymentData(invoice);
      case 'draft': return invoice.status === 'draft';
      case 'cancelled': return invoice.status === 'cancelled';
      default: return true;
    }
  }).sort((a, b) => String(b.invoice.issue_date ?? '').localeCompare(String(a.invoice.issue_date ?? '')) || String(b.invoice.invoice_number ?? '').localeCompare(String(a.invoice.invoice_number ?? '')));
  return <Card className="min-w-0 rounded-2xl border-border">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
      <div><h3 className="text-sm font-semibold">Factures de la période</h3><p className="mt-1 text-xs text-muted-foreground">{filtered.length} facture(s) · règlements connus, non certifiés par la banque</p></div>
      <Select value={filter} onValueChange={(value) => { setFilter(value as InvoiceFilter); setLimit(8); }}>
        <SelectTrigger aria-label="Filtrer les factures" className="h-10 w-full rounded-xl sm:w-[200px]"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Tous les statuts</SelectItem><SelectItem value="open">À encaisser</SelectItem><SelectItem value="overdue">En retard</SelectItem><SelectItem value="paid">Payées (CRM)</SelectItem><SelectItem value="unknown">À rapprocher</SelectItem><SelectItem value="draft">Brouillons</SelectItem><SelectItem value="cancelled">Annulées</SelectItem>
        </SelectContent>
      </Select>
    </div>
    {filtered.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">Aucune facture pour ce filtre.</p> : <>
      <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,0.65fr)_minmax(0,0.85fr)_repeat(3,minmax(0,0.8fr))] gap-3 bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground lg:grid"><span>Facture / Client</span><span>Date</span><span>Statut CRM / banque</span><span className="text-right">Montant TTC</span><span className="text-right">Encaissé connu</span><span className="text-right">Reste dû connu</span></div>
      <div className="divide-y divide-border">{filtered.slice(0, limit).map(({ invoice, contactName }) => {
        const status = invoiceDisplayStatus(invoice, now); const known = isDefinitiveInvoice(invoice) && hasCompletePaymentData(invoice);
        return <div key={invoice.id} className="grid min-w-0 grid-cols-2 items-start gap-2 p-4 text-sm lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.65fr)_minmax(0,0.85fr)_repeat(3,minmax(0,0.8fr))] lg:items-center lg:gap-3">
          <div className="min-w-0"><p className="break-words font-semibold">{invoice.invoice_number}</p><p className="break-words text-xs text-muted-foreground">{contactName}</p></div>
          <span className="text-right text-xs text-muted-foreground lg:text-left">{formatDate(invoice.issue_date)}</span>
          <div className="col-span-2 space-y-1 lg:col-span-1"><Badge variant="secondary" className={cn('max-w-full whitespace-normal rounded-md text-[10px]', status.tone)}>{status.label}</Badge>{invoice.status !== 'draft' && invoice.status !== 'cancelled' && <p className="text-[11px] leading-snug text-muted-foreground">Crédit bancaire non vérifié</p>}</div>
          <div className="col-span-2 grid grid-cols-3 gap-2 text-xs lg:contents">
            <div className="min-w-0 lg:text-right"><p className="text-muted-foreground lg:hidden">{isDefinitiveInvoice(invoice) ? "Facturé TTC" : "Montant hors CA"}</p><p className="mt-1 break-words font-semibold tabular-nums lg:mt-0">{euro.format(numeric(invoice.amount_ttc))}</p></div>
            <div className="min-w-0 lg:text-right"><p className="text-muted-foreground lg:hidden">Encaissé</p><p className="mt-1 break-words font-semibold tabular-nums lg:mt-0">{known ? euro.format(numeric(invoice.amount_paid)) : isDefinitiveInvoice(invoice) ? 'Non sync.' : 'Hors CA'}</p></div>
            <div className="min-w-0 lg:text-right"><p className="text-muted-foreground lg:hidden">Reste dû</p><p className="mt-1 break-words font-semibold tabular-nums lg:mt-0">{known ? euro.format(outstandingAmount(invoice)) : isDefinitiveInvoice(invoice) ? 'Non sync.' : 'Hors CA'}</p></div>
          </div>
        </div>;
      })}</div>
      {filtered.length > limit && <div className="p-3"><Button variant="outline" className="w-full rounded-xl" onClick={() => setLimit((value) => value + 20)}>Afficher plus</Button></div>}
    </>}
  </Card>;
}

function FinancialStatementCard({ totals }: { totals: FinancialTotals }) {
  return (
    <Card className="rounded-2xl border border-border p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-sm font-semibold">Calcul de la marge brute</h2><p className="mt-1 text-xs text-muted-foreground">Revenus HT moins achats fournisseurs HT</p></div>
        <CircleDollarSign className="h-4 w-4 text-primary" />
      </div>
      <div className="mt-5 space-y-3">
        <StatementRow label="Chiffre d'affaires HT" value={totals.amountHt} />
        <StatementRow label="Avoirs clients connus HT" value={-totals.creditsHt} tone="danger" />
        <div className="border-t border-border pt-3"><StatementRow label={totals.creditUnknownCount ? 'CA net HT connu' : 'CA net HT'} value={totals.netRevenueHt} strong /></div>
        <StatementRow label="Achats finalisés HT" value={-totals.supplierFinalHt} tone="danger" />
        <StatementRow label="BL engagés provisoires HT" value={-totals.supplierProvisionalHt} tone="danger" />
        <div className="border-t border-border pt-3"><StatementRow label={totals.creditUnknownCount ? 'Marge brute provisoire HT' : 'Marge brute HT'} value={totals.margin} strong tone={totals.margin >= 0 ? 'success' : 'danger'} /></div>
        <div className="flex items-center justify-between gap-4 text-xs"><span className="text-muted-foreground">Taux de marge brute</span><span className="font-semibold tabular-nums text-done">{formatPercent(ratio(totals.margin, totals.netRevenueHt))}</span></div>
      </div>
    </Card>
  );
}

function StatementRow({ label, value, strong, tone }: { label: string; value: number; strong?: boolean; tone?: 'success' | 'danger' }) {
  return (
    <div className={cn('flex items-center justify-between gap-4 text-xs', strong && 'text-sm font-semibold')}>
      <span className={strong ? 'text-foreground' : 'text-muted-foreground'}>{label}</span>
      <span className={cn('tabular-nums', tone === 'success' && 'text-done', tone === 'danger' && 'text-urgent')}>{euro.format(value)}</span>
    </div>
  );
}

function ForecastCard({ forecast, total }: { forecast: ReturnType<typeof buildForecast>; total: number }) {
  return (
    <Card className="rounded-2xl border border-border p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-sm font-semibold">Prévision de trésorerie</h2><p className="mt-1 text-xs text-muted-foreground">Quand le reste dû doit entrer</p></div>
        <CalendarClock className="h-4 w-4 text-primary" />
      </div>
      <div className="mt-5 space-y-4">
        <ProgressRow label="Déjà en retard" value={forecast.overdue} total={total} color="bg-urgent" />
        <ProgressRow label="Dans les 7 jours" value={forecast.days7} total={total} color="bg-due" />
        <ProgressRow label="Dans les 8 à 30 jours" value={forecast.days30} total={total} color="bg-primary" />
        <ProgressRow label="Après 30 jours" value={forecast.later} total={total} color="bg-upcoming" />
        <ProgressRow label="Sans échéance" value={forecast.noDueDate} total={total} color="bg-muted-foreground" />
      </div>
    </Card>
  );
}

function InvoiceStatusCard({ statuses, total }: { statuses: ReturnType<typeof buildStatuses>; total: number }) {
  return (
    <Card className="rounded-2xl border border-border p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-sm font-semibold">Statut des factures</h2><p className="mt-1 text-xs text-muted-foreground">Volume et montant par étape</p></div>
        <ListChecks className="h-4 w-4 text-primary" />
      </div>
      <div className="mt-5 space-y-4">
        {statuses.map((status) => (
          <div key={status.id}>
            <div className="mb-2 flex items-center justify-between gap-3 text-xs">
              <span className="text-muted-foreground">{status.label} <span className="text-[10px]">({status.count})</span></span>
              <span className="font-medium tabular-nums">{euro.format(status.amount)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', status.color)} style={{ width: `${['draft', 'cancelled'].includes(status.id) ? 0 : Math.min(100, ratio(status.amount, total))}%` }} /></div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function DataQualityCard({ quality }: { quality: ReturnType<typeof buildQuality> }) {
  const totalIssues = quality.reduce((total, item) => total + item.count, 0);
  return (
    <Card className="rounded-2xl border border-border p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-sm font-semibold">Fiabilité des données</h2><p className="mt-1 text-xs text-muted-foreground">Points à compléter pour mieux piloter</p></div>
        {totalIssues ? <TriangleAlert className="h-4 w-4 text-due" /> : <CheckCircle2 className="h-4 w-4 text-done" />}
      </div>
      <div className="mt-5 space-y-3">
        {quality.map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2.5">
            <span className="text-xs text-muted-foreground">{item.label}</span>
            <Badge variant="secondary" className={cn('rounded-full tabular-nums', item.count ? 'bg-due-soft text-due' : 'bg-done-soft text-done')}>{item.count}</Badge>
          </div>
        ))}
      </div>
      <p className="mt-4 text-[11px] leading-4 text-muted-foreground">La marge brute repose sur les factures et achats présents dans le CRM. Elle ne remplace pas le résultat comptable net.</p>
    </Card>
  );
}

function TopCustomersTable({ rows }: { rows: ReturnType<typeof buildTopCustomers> }) {
  return (
    <Card className="overflow-hidden rounded-2xl border border-border">
      <div className="flex items-start justify-between gap-3 border-b border-border p-5">
        <div><h2 className="text-sm font-semibold">Clients principaux</h2><p className="mt-1 text-xs text-muted-foreground">Chiffre d'affaires net, encaissement et exposition</p></div>
        <UsersRound className="h-4 w-4 text-primary" />
      </div>
      {rows.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">Aucune facture sur cette période.</p> : (
        <Table>
          <TableHeader><TableRow className="hover:bg-transparent"><TableHead>Client</TableHead><TableHead className="text-right">Factures</TableHead><TableHead className="text-right">CA net</TableHead><TableHead className="text-right">Encaissé</TableHead><TableHead className="text-right">Reste dû</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((row) => (
            <TableRow key={row.id}><TableCell className="font-medium">{row.name}</TableCell><TableCell className="text-right text-muted-foreground">{row.count}</TableCell><TableCell className="text-right tabular-nums">{euro.format(row.revenue)}</TableCell><TableCell className="text-right tabular-nums text-done">{euro.format(row.collected)}</TableCell><TableCell className={cn('text-right font-medium tabular-nums', row.outstanding > 0 && 'text-urgent')}>{euro.format(row.outstanding)}</TableCell></TableRow>
          ))}</TableBody>
        </Table>
      )}
    </Card>
  );
}

function BreakdownCard({ icon: Icon, title, description, rows, empty }: {
  icon: typeof Landmark;
  title: string;
  description: string;
  rows: Array<{ id: string; label: string; amount: number; detail: string }>;
  empty: string;
}) {
  const total = sum(rows.map((row) => row.amount));
  return (
    <Card className="rounded-2xl border border-border p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold">{title}</h2><p className="mt-1 text-xs text-muted-foreground">{description}</p></div><Icon className="h-4 w-4 text-primary" /></div>
      {rows.length === 0 ? <p className="mt-5 rounded-lg bg-muted/50 p-4 text-xs leading-5 text-muted-foreground">{empty}</p> : (
        <div className="mt-5 space-y-4">{rows.map((row) => (
          <div key={row.id}><div className="mb-2 flex justify-between gap-3 text-xs"><span className="text-muted-foreground">{row.label} <span className="text-[10px]">{row.detail}</span></span><span className="font-medium tabular-nums">{euro.format(row.amount)}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, ratio(row.amount, total))}%` }} /></div></div>
        ))}</div>
      )}
    </Card>
  );
}

function MetricCard({ icon: Icon, label, value, detail, trend, tone = 'neutral' }: {
  icon: typeof Receipt;
  label: string;
  value: string;
  detail: string;
  trend?: number;
  tone?: 'neutral' | 'success' | 'danger';
}) {
  return (
    <Card className="min-w-0 rounded-2xl border border-border p-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg', tone === 'danger' ? 'bg-urgent-soft text-urgent' : tone === 'success' ? 'bg-done-soft text-done' : 'bg-primary/10 text-primary')}>
          <Icon className="h-4 w-4" />
        </div>
        {trend !== undefined && <TrendBadge value={trend} />}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 break-words text-xl font-bold tabular-nums tracking-tight sm:text-2xl">{value}</p>
      <p className="mt-1 min-h-8 text-[11px] leading-4 text-muted-foreground">{detail}</p>
    </Card>
  );
}

function TrendBadge({ value }: { value: number }) {
  const positive = value >= 0;
  return (
    <Badge variant="secondary" className={cn('rounded-full text-[10px]', positive ? 'bg-done-soft text-done' : 'bg-urgent-soft text-urgent')}>
      {positive ? <ArrowUpRight className="mr-0.5 h-3 w-3" /> : <ArrowDownRight className="mr-0.5 h-3 w-3" />}
      {Math.abs(value).toLocaleString('fr-FR', { maximumFractionDigits: 0 })}%
    </Badge>
  );
}

function ProgressRow({ label, value, total, color }: { label: string; value: number; total: number; color: string }) {
  const percent = Math.min(100, ratio(value, total));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-4 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">{euro.format(value)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full transition-[width] duration-700', color)} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[11px] text-muted-foreground">{label}</p><p className="mt-1 text-sm font-semibold tabular-nums">{value}</p></div>;
}

function OverdueTable({ rows }: { rows: ReturnType<typeof buildView>['overdue'] }) {
  return (
    <Card className="overflow-hidden rounded-2xl border border-border">
      <div className="flex items-start justify-between gap-3 border-b border-border p-5">
        <div>
          <h2 className="text-sm font-semibold">Factures à relancer en priorité</h2>
          <p className="mt-1 text-xs text-muted-foreground">Classées par ancienneté puis par montant restant</p>
        </div>
        <WalletCards className="h-4 w-4 text-urgent" />
      </div>
      {rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-10 text-center">
          <CheckCircle2 className="h-7 w-7 text-done" />
          <p className="mt-3 text-sm font-medium">Aucun impayé arrivé à échéance</p>
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Facture</TableHead>
              <TableHead>Client</TableHead>
              <TableHead>Échéance</TableHead>
              <TableHead className="text-right">Retard</TableHead>
              <TableHead className="text-right">Reste dû</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.invoice.id}>
                <TableCell className="font-medium">{row.invoice.invoice_number}</TableCell>
                <TableCell className="text-muted-foreground">{row.contactName}</TableCell>
                <TableCell className="text-muted-foreground">{formatDate(row.invoice.due_date)}</TableCell>
                <TableCell className="text-right"><Badge variant="outline" className="rounded-full border-urgent/25 bg-urgent-soft text-urgent">{row.daysLate} j</Badge></TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{euro.format(outstandingAmount(row.invoice))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}

function LoadingState() {
  return (
    <div className="flex min-h-[420px] items-center justify-center">
      <div className="text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" /><p className="mt-3 text-sm text-muted-foreground">Calcul des indicateurs financiers…</p></div>
    </div>
  );
}

function buildView(data: FinancialDashboardData, selection: FinancialSelection) {
  const now = new Date();
  const range = periodRange(selection, now);
  const invoices = data.invoices.filter((item) => inFinancialRange(item.issue_date, range.start, range.end));
  const credits = data.credits.filter((item) => inFinancialRange(item.issue_date ?? item.created_at, range.start, range.end));
  const periodInvoiceIds = new Set(invoices.filter(isDefinitiveInvoice).map((invoice) => invoice.id));
  const quotes = data.quotes.filter((item) => inFinancialRange(item.created_at, range.start, range.end));
  const gifts = data.gifts.filter((item) => inFinancialRange(item.given_at ?? item.created_at, range.start, range.end));
  const definitiveInvoiceIds = new Set(data.invoices.filter(isDefinitiveInvoice).map((item) => item.id));
  const eligiblePayments = data.payments.filter((item) => !item.invoice_id || definitiveInvoiceIds.has(item.invoice_id));
  const payments = eligiblePayments.filter((item) => inFinancialRange(item.payment_date, range.start, range.end));
  const invoicesWithDetailedPayments = new Set(eligiblePayments.map((payment) => payment.invoice_id).filter((id): id is string => Boolean(id)));
  const supplierExpenses = data.supplierExpenses.filter((item) => inFinancialRange(item.invoice_date, range.start, range.end));
  const totals = calculateTotals(invoices, credits, quotes, gifts, supplierExpenses);

  const previous = range.previousStart && range.previousEnd
    ? calculateTotals(
      data.invoices.filter((item) => inFinancialRange(item.issue_date, range.previousStart, range.previousEnd)),
      data.credits.filter((item) => inFinancialRange(item.issue_date ?? item.created_at, range.previousStart, range.previousEnd)),
      data.quotes.filter((item) => inFinancialRange(item.created_at, range.previousStart, range.previousEnd)),
      data.gifts.filter((item) => inFinancialRange(item.given_at ?? item.created_at, range.previousStart, range.previousEnd)),
      data.supplierExpenses.filter((item) => inFinancialRange(item.invoice_date, range.previousStart, range.previousEnd)),
    )
    : null;

  const contacts = new Map(data.contacts.map((contact) => [contact.id, [contact.first_name, contact.last_name].filter(Boolean).join(' ') || 'Client sans nom']));
  const invoiceRows = invoices.map((invoice) => ({
    invoice,
    contactName: invoice.contact_id ? contacts.get(invoice.contact_id) ?? 'Client inconnu' : 'Client non rattaché',
  }));
  const overdue = invoiceRows
    .filter(({ invoice }) => isOverdue(invoice, now))
    .map(({ invoice, contactName }) => ({
      invoice,
      contactName,
      daysLate: Math.max(1, daysBetween(new Date(invoice.due_date ?? invoice.issue_date), now)),
    }))
    .sort((a, b) => b.daysLate - a.daysLate || outstandingAmount(b.invoice) - outstandingAmount(a.invoice))
    .slice(0, 8);

  const firstInvoiceDate = earliestCalendarDate(invoices.filter(isDefinitiveInvoice).map((invoice) => invoice.issue_date));
  const coverageStart = range.start && firstInvoiceDate
    ? new Date(Math.max(range.start.getTime(), firstInvoiceDate.getTime()))
    : range.start ?? firstInvoiceDate ?? financialCalendarDate(now)!;
  const periodDays = Math.max(1, calendarDaysBetween(coverageStart, range.end) + 1);

  return {
    period: selection.period,
    range,
    totals,
    previous,
    timeline: buildTimeline(
      data.invoices.filter(isDefinitiveInvoice),
      credits,
      payments,
      invoicesWithDetailedPayments,
      selection.period,
      range,
      now,
    ),
    overdue,
    aging: buildAging(invoices, now),
    collectionRate: ratio(totals.collected, totals.paymentTrackedBilled),
    quoteRate: ratio(totals.acceptedQuotes, totals.quoteCount),
    estimatedDso: totals.paymentTrackedBilled > 0 ? (totals.outstanding / totals.paymentTrackedBilled) * periodDays : 0,
    forecast: buildForecast(invoices, now),
    statuses: buildStatuses(invoices),
    topCustomers: buildTopCustomers(invoices, credits, contacts),
    paymentMethods: buildPaymentMethods(invoices.filter(isDefinitiveInvoice), eligiblePayments.filter((item) => item.invoice_id && periodInvoiceIds.has(item.invoice_id)), invoicesWithDetailedPayments),
    insurerExposure: buildInsurerExposure(invoices, data),
    invoiceSources: buildInvoiceSources(invoices),
    quality: buildQuality(invoices, supplierExpenses, data.profitability),
    invoiceRows,
  };
}

function calculateTotals(
  invoices: Invoice[],
  credits: OnifyCreditNote[],
  quotes: FinancialDashboardData['quotes'],
  gifts: FinancialDashboardData['gifts'],
  supplierExpenses: FinancialDashboardData['supplierExpenses'],
): FinancialTotals {
  const activeInvoices = invoices.filter(isDefinitiveInvoice);
  const paymentTrackedInvoices = activeInvoices.filter(hasCompletePaymentData);
  const paymentUnknownInvoices = activeInvoices.filter((invoice) => !hasCompletePaymentData(invoice));
  const creditUnknownInvoices = activeInvoices.filter((invoice) => invoice.credit_data_complete === false);
  const activeCredits = credits.filter(isDefinitiveCredit);
  const billed = sum(activeInvoices.map((invoice) => numeric(invoice.amount_ttc)));
  const amountHt = sum(activeInvoices.map((invoice) => numeric(invoice.amount_ht)));
  const creditAmount = sum(activeCredits.map((credit) => numeric(credit.amount_ttc)));
  const creditAmountHt = sum(activeCredits.map(creditAmountExcludingTax));
  const supplierPurchasesHt = sum(supplierExpenses.map((expense) => numeric(expense.amount_ht)));
  const supplierPurchasesTtc = sum(supplierExpenses.map((expense) => numeric(expense.amount_ttc)));
  const supplierProvisionalHt = sum(supplierExpenses
    .filter((expense) => expense.amount_basis === 'provisional')
    .map((expense) => numeric(expense.amount_ht)));
  const supplierFinalHt = supplierPurchasesHt - supplierProvisionalHt;
  const supplierCardTtc = sum(supplierExpenses
    .filter((expense) => expense.payment_method === 'card')
    .map((expense) => numeric(expense.amount_ttc)));
  const supplierOutstandingTtc = sum(supplierExpenses
    .filter((expense) => ['unpaid', 'scheduled'].includes(expense.payment_status ?? ''))
    .map((expense) => numeric(expense.amount_ttc)));
  const supplierReviewCount = supplierExpenses.filter((expense) => expense.needs_review).length;
  const netRevenueHt = amountHt - creditAmountHt;
  const acceptedQuotes = quotes.filter((quote) => quote.status === 'accepted');
  const now = new Date();
  const overdueInvoices = activeInvoices.filter((invoice) => isOverdue(invoice, now));
  return {
    amountHt,
    vat: Math.max(0, billed - amountHt),
    billed,
    credits: creditAmount,
    creditsHt: creditAmountHt,
    draftCredits: credits.length - activeCredits.length,
    netRevenue: billed - creditAmount,
    netRevenueHt,
    collected: sum(paymentTrackedInvoices.map((invoice) => numeric(invoice.amount_paid))),
    outstanding: sum(paymentTrackedInvoices.map(outstandingAmount)),
    paymentTrackedBilled: sum(paymentTrackedInvoices.map((invoice) => numeric(invoice.amount_ttc))),
    paymentUnknownCount: paymentUnknownInvoices.length,
    paymentUnknownBilled: sum(paymentUnknownInvoices.map((invoice) => numeric(invoice.amount_ttc))),
    creditUnknownCount: creditUnknownInvoices.length,
    creditUnknownBilled: sum(creditUnknownInvoices.map((invoice) => numeric(invoice.amount_ttc))),
    margin: netRevenueHt - supplierPurchasesHt,
    supplierPurchasesHt,
    supplierPurchasesTtc,
    supplierPurchaseDocuments: supplierExpenses.length,
    supplierProvisionalHt,
    supplierFinalHt,
    supplierCardTtc,
    supplierOutstandingTtc,
    supplierReviewCount,
    gifts: sum(gifts.filter((gift) => gift.status !== 'cancelled').map((gift) => numeric(gift.amount))),
    invoiceCount: activeInvoices.length,
    overdueCount: overdueInvoices.length,
    overdueAmount: sum(overdueInvoices.map(outstandingAmount)),
    acceptedQuotes: acceptedQuotes.length,
    quoteCount: quotes.length,
    acceptedQuoteAmount: sum(acceptedQuotes.map((quote) => numeric(quote.amount_ttc))),
    insurance: sum(activeInvoices.map((invoice) => numeric(invoice.insurance_amount))),
    franchise: sum(activeInvoices.map((invoice) => numeric(invoice.franchise_amount))),
  };
}

function buildTimeline(
  invoices: Invoice[],
  credits: OnifyCreditNote[],
  payments: FinancialDashboardData['payments'],
  invoicesWithDetailedPayments: ReadonlySet<string>,
  period: FinancialPeriod,
  range: DateRange,
  now: Date,
): TimelinePoint[] {
  const start = range.start ?? earliestCalendarDate([
    ...invoices.filter(isDefinitiveInvoice).map((item) => item.issue_date),
    ...invoices.filter(isDefinitiveInvoice).map((item) => item.payment_date),
    ...credits.filter(isDefinitiveCredit).map((item) => item.issue_date ?? item.created_at),
    ...payments.map((item) => item.payment_date),
  ]) ?? new Date(Date.UTC(financialCalendarDate(now)!.getUTCFullYear(), 0, 1));
  const monthly = period === 'all' || calendarDaysBetween(start, range.end) > 62;
  const points = new Map<string, TimelinePoint>();
  const cursor = new Date(start);
  if (monthly) cursor.setUTCDate(1);
  let guard = 0;
  while (cursor <= range.end && guard < 370) {
    const key = monthly ? monthKey(cursor) : dayKey(cursor);
    points.set(key, { key, label: monthly ? monthLabel(cursor) : dayLabel(cursor), facture: 0, encaisse: 0, avoirs: 0 });
    if (monthly) cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard++;
  }
  for (const invoice of invoices.filter(isDefinitiveInvoice)) {
    if (inFinancialRange(invoice.issue_date, range.start, range.end)) {
      const date = financialCalendarDate(invoice.issue_date)!;
      const point = points.get(monthly ? monthKey(date) : dayKey(date));
      if (point) point.facture += numeric(invoice.amount_ttc);
    }
    // A CRM date is not a bank proof. Do not invent dates for undated or
    // partially documented consolidated payments, and avoid double counting.
    if (invoice.status === 'paid' && hasCompletePaymentData(invoice) &&
        !invoicesWithDetailedPayments.has(invoice.id) &&
        inFinancialRange(invoice.payment_date, range.start, range.end)) {
      const date = financialCalendarDate(invoice.payment_date)!;
      const point = points.get(monthly ? monthKey(date) : dayKey(date));
      if (point) point.encaisse += numeric(invoice.amount_paid);
    }
  }
  for (const payment of payments) {
    const date = financialCalendarDate(payment.payment_date);
    if (!date) continue;
    const point = points.get(monthly ? monthKey(date) : dayKey(date));
    if (point) point.encaisse += numeric(payment.amount);
  }
  for (const credit of credits.filter(isDefinitiveCredit)) {
    const date = financialCalendarDate(credit.issue_date ?? credit.created_at);
    if (!date) continue;
    const point = points.get(monthly ? monthKey(date) : dayKey(date));
    if (point) point.avoirs += numeric(credit.amount_ttc);
  }
  return [...points.values()];
}

function buildAging(invoices: Invoice[], now: Date) {
  const result = { upcoming: 0, days30: 0, days60: 0, over60: 0 };
  for (const invoice of invoices.filter(isDefinitiveInvoice)) {
    const amount = outstandingAmount(invoice);
    if (amount <= 0) continue;
    const due = validDate(invoice.due_date);
    if (!due || due >= now) result.upcoming += amount;
    else {
      const late = daysBetween(due, now);
      if (late <= 30) result.days30 += amount;
      else if (late <= 60) result.days60 += amount;
      else result.over60 += amount;
    }
  }
  return result;
}

function buildForecast(invoices: Invoice[], now: Date) {
  const result = { overdue: 0, days7: 0, days30: 0, later: 0, noDueDate: 0 };
  for (const invoice of invoices.filter(isDefinitiveInvoice)) {
    const amount = outstandingAmount(invoice);
    if (amount <= 0) continue;
    const due = validDate(invoice.due_date);
    if (!due) result.noDueDate += amount;
    else {
      const days = daysBetween(now, due);
      if (days < 0) result.overdue += amount;
      else if (days <= 7) result.days7 += amount;
      else if (days <= 30) result.days30 += amount;
      else result.later += amount;
    }
  }
  return result;
}

function buildStatuses(invoices: Invoice[]) {
  const definitions: Array<{ status: Invoice['status']; label: string; color: string }> = [
    { status: 'paid', label: 'Payées', color: 'bg-done' },
    { status: 'partial', label: 'Partiellement payées', color: 'bg-due' },
    { status: 'sent', label: 'Envoyées', color: 'bg-primary' },
    { status: 'overdue', label: 'En retard', color: 'bg-urgent' },
    { status: 'draft', label: 'Brouillons (hors CA)', color: 'bg-muted-foreground' },
    { status: 'cancelled', label: 'Annulées (hors CA)', color: 'bg-muted-foreground' },
  ];
  const paymentUnknown = invoices.filter((invoice) => isDefinitiveInvoice(invoice) && !hasCompletePaymentData(invoice));
  return [
    {
      id: 'payment-unknown',
      label: 'Paiement à rapprocher',
      color: 'bg-due',
      count: paymentUnknown.length,
      amount: sum(paymentUnknown.map((invoice) => numeric(invoice.amount_ttc))),
    },
    ...definitions.map((definition) => {
      const rows = invoices.filter((invoice) => invoice.status === definition.status && (!isDefinitiveInvoice(invoice) || hasCompletePaymentData(invoice)));
      return {
        id: definition.status,
        label: definition.label,
        color: definition.color,
        count: rows.length,
        amount: sum(rows.map((invoice) => numeric(invoice.amount_ttc))),
      };
    }),
  ];
}

function buildTopCustomers(
  invoices: Invoice[],
  credits: OnifyCreditNote[],
  contacts: Map<string, string>,
) {
  const rows = new Map<string, { id: string; name: string; count: number; revenue: number; collected: number; outstanding: number }>();
  for (const invoice of invoices.filter(isDefinitiveInvoice)) {
    const id = invoice.contact_id ?? '__unassigned';
    const row = rows.get(id) ?? {
      id,
      name: invoice.contact_id ? contacts.get(invoice.contact_id) ?? 'Client inconnu' : 'Client non rattaché',
      count: 0, revenue: 0, collected: 0, outstanding: 0,
    };
    row.count++;
    row.revenue += numeric(invoice.amount_ttc);
    row.collected += hasCompletePaymentData(invoice) ? numeric(invoice.amount_paid) : 0;
    row.outstanding += outstandingAmount(invoice);
    rows.set(id, row);
  }
  for (const credit of credits.filter(isDefinitiveCredit)) {
    const id = credit.contact_id ?? '__unassigned';
    const row = rows.get(id);
    if (row) row.revenue -= numeric(credit.amount_ttc);
  }
  return [...rows.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10);
}

function buildPaymentMethods(invoices: Invoice[], payments: FinancialDashboardData['payments'], detailedInvoiceIds: ReadonlySet<string>) {
  const labels: Record<string, string> = {
    transfer: 'Virement', check: 'Chèque', cash: 'Espèces', card: 'Carte', other: 'Autre',
  };
  const grouped = new Map<string, { id: string; label: string; amount: number; count: number }>();
  for (const payment of payments) {
    const id = payment.payment_method || 'other';
    const row = grouped.get(id) ?? { id, label: labels[id] ?? id, amount: 0, count: 0 };
    row.amount += numeric(payment.amount);
    row.count++;
    grouped.set(id, row);
  }
  const consolidated = sum(invoices
    .filter((invoice) => hasCompletePaymentData(invoice) && !detailedInvoiceIds.has(invoice.id))
    .map((invoice) => numeric(invoice.amount_paid)));
  if (consolidated > 0) {
    grouped.set('consolidated', {
      id: 'consolidated', label: 'Onify consolidé', amount: consolidated,
      count: invoices.filter((invoice) => hasCompletePaymentData(invoice) && !detailedInvoiceIds.has(invoice.id) && numeric(invoice.amount_paid) > 0).length,
    });
  }
  return [...grouped.values()]
    .sort((a, b) => b.amount - a.amount)
    .map((row) => ({ ...row, detail: `· ${row.count} opération${row.count > 1 ? 's' : ''}` }));
}

function buildInvoiceSources(invoices: Invoice[]) {
  const labels: Record<string, string> = {
    crm: 'CRM',
    onify: 'Onify',
    reseau_glass: 'Réseau Glass',
  };
  const grouped = new Map<string, { id: string; label: string; amount: number; count: number }>();
  for (const invoice of invoices.filter(isDefinitiveInvoice)) {
    const id = invoice.source_system ?? (invoice.onify_invoice_id ? 'onify' : 'crm');
    const row = grouped.get(id) ?? { id, label: labels[id] ?? id, amount: 0, count: 0 };
    row.amount += numeric(invoice.amount_ttc);
    row.count++;
    grouped.set(id, row);
  }
  return [...grouped.values()]
    .sort((a, b) => b.amount - a.amount)
    .map((row) => ({ ...row, detail: `· ${row.count} facture${row.count > 1 ? 's' : ''}` }));
}

function buildInsurerExposure(invoices: Invoice[], data: FinancialDashboardData) {
  const caseInsurers = new Map(data.cases.map((item) => [item.id, item.insurer_id]));
  const insurerNames = new Map(data.insurers.map((item) => [item.id, item.name]));
  const grouped = new Map<string, { id: string; label: string; amount: number; count: number }>();
  for (const invoice of invoices.filter((item) => isDefinitiveInvoice(item) && numeric(item.insurance_amount) > 0)) {
    const insurerId = invoice.case_id ? caseInsurers.get(invoice.case_id) ?? '__unknown' : '__unknown';
    const row = grouped.get(insurerId) ?? {
      id: insurerId,
      label: insurerId === '__unknown' ? 'Assureur non renseigné' : insurerNames.get(insurerId) ?? 'Assureur inconnu',
      amount: 0,
      count: 0,
    };
    row.amount += numeric(invoice.insurance_amount);
    row.count++;
    grouped.set(insurerId, row);
  }
  return [...grouped.values()]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6)
    .map((row) => ({ ...row, detail: `· ${row.count} facture${row.count > 1 ? 's' : ''}` }));
}

function buildQuality(
  invoices: Invoice[],
  supplierExpenses: FinancialDashboardData['supplierExpenses'],
  profitability: FinancialDashboardData['profitability'],
) {
  const active = invoices.filter(isDefinitiveInvoice);
  const quality = [
    { label: 'Factures sans client', count: active.filter((invoice) => !invoice.contact_id).length },
    { label: 'Factures aux règlements non synchronisés', count: active.filter((invoice) => !hasCompletePaymentData(invoice)).length },
    { label: 'Factures aux avoirs non rapprochés', count: active.filter((invoice) => invoice.credit_data_complete === false).length },
    { label: 'Restes dus sans échéance', count: active.filter((invoice) => outstandingAmount(invoice) > 0 && !invoice.due_date).length },
    { label: 'Achats fournisseurs sans détail', count: supplierExpenses.filter((expense) => expense.items.length === 0).length },
    { label: 'Factures encore en brouillon', count: invoices.filter((invoice) => invoice.status === 'draft').length },
  ];
  if (profitability.length > 0) {
    const knownCosts = new Set(profitability.filter((item) => item.supplier_cost_known).map((item) => item.invoice_id));
    quality.splice(1, 0, {
      label: 'Factures sans coût fournisseur rapproché',
      count: active.filter((invoice) => !knownCosts.has(invoice.id)).length,
    });
  }
  return quality;
}

function exportFinancialCsv(view: ReturnType<typeof buildView>) {
  const header = ['Facture', 'Source', 'Date', 'Client', 'Statut', 'Inclus dans le CA', 'Montant HT', 'TVA', 'Montant TTC', 'Encaissé', 'Reste dû', 'Marge estimée'];
  const rows = view.invoiceRows.map(({ invoice, contactName }) => [
    invoice.invoice_number,
    invoice.source_system ?? (invoice.onify_invoice_id ? 'onify' : 'crm'),
    formatDate(invoice.issue_date),
    contactName,
    invoice.status,
    isDefinitiveInvoice(invoice) ? 'Oui' : 'Non',
    numeric(invoice.amount_ht),
    Math.max(0, numeric(invoice.amount_ttc) - numeric(invoice.amount_ht)),
    numeric(invoice.amount_ttc),
    !isDefinitiveInvoice(invoice) ? 'Hors CA' : hasCompletePaymentData(invoice) ? numeric(invoice.amount_paid) : 'Non synchronisé',
    !isDefinitiveInvoice(invoice) ? 'Hors CA' : hasCompletePaymentData(invoice) ? outstandingAmount(invoice) : 'Non synchronisé',
    numeric(invoice.estimated_margin),
  ]);
  const csv = `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(';')).join('\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `pilotage-financier-${view.period}-${view.range.start ? calendarKey(view.range.start) : "tout"}-${calendarKey(view.range.end)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function csvCell(value: unknown): string {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function isDefinitiveInvoice(invoice: Invoice): boolean {
  return ['sent', 'paid', 'partial', 'overdue'].includes(invoice.status);
}

function isDefinitiveCredit(credit: OnifyCreditNote): boolean {
  const status = String(credit.status ?? '').trim().toLocaleLowerCase('fr-FR');
  if (!status || status.includes('brouillon') || status.includes('draft') || status.includes('annul') || status.includes('cancel')) return false;
  return true;
}

function outstandingAmount(invoice: Invoice): number {
  // Une source sans detail de paiement contribue au CA facture, mais ne doit
  // jamais etre transformee artificiellement en impaye.
  if (!hasCompletePaymentData(invoice)) return 0;
  // Le statut metier est prioritaire : certaines anciennes factures Onify
  // payees conservent un reliquat technique qui ne doit pas devenir un impaye.
  if (invoice.status === 'paid' || !isDefinitiveInvoice(invoice)) return 0;
  const stored = numeric(invoice.remaining_amount);
  if (stored > 0) return stored;
  return Math.max(0, numeric(invoice.amount_ttc) - numeric(invoice.amount_paid));
}

function hasCompletePaymentData(invoice: Invoice): boolean {
  return invoice.payment_data_complete !== false;
}

function isOverdue(invoice: Invoice, now: Date): boolean {
  if (invoice.status === 'paid' || !isDefinitiveInvoice(invoice) || outstandingAmount(invoice) <= 0) return false;
  const due = validDate(invoice.due_date);
  return invoice.status === 'overdue' || Boolean(due && due < now);
}

function variation(current: number, previous: number | undefined): number | undefined {
  if (previous === undefined || previous === 0) return undefined;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function ratio(value: number, total: number): number {
  return total > 0 ? (value / total) * 100 : 0;
}

function safeDivide(value: number, total: number): number {
  return total > 0 ? value / total : 0;
}

function numeric(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function creditAmountExcludingTax(credit: OnifyCreditNote): number {
  const totals = credit.onify_payload?.totals;
  if (totals && typeof totals === 'object' && !Array.isArray(totals)) {
    const values = totals as Record<string, unknown>;
    const exact = numeric(values.final_total_ht ?? values.total_ht ?? values.subtotal_ht);
    if (exact > 0) return exact;
  }
  return numeric(credit.amount_ttc) / 1.2;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function validDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function earliestCalendarDate(values: Array<string | null | undefined>): Date | null {
  const dates = values.map(financialCalendarDate).filter((value): value is Date => Boolean(value));
  return dates.length ? new Date(Math.min(...dates.map((value) => value.getTime()))) : null;
}

function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000);
}

function dayKey(date: Date): string {
  return calendarKey(date);
}

function monthKey(date: Date): string {
  return calendarKey(date).slice(0, 7);
}

function dayLabel(date: Date): string {
  return date.toLocaleDateString('fr-FR', { timeZone: 'UTC', day: '2-digit', month: '2-digit' });
}

function monthLabel(date: Date): string {
  return date.toLocaleDateString('fr-FR', { timeZone: 'UTC', month: 'short', year: '2-digit' }).replace('.', '');
}

function compactEuro(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M€`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} k€`;
  return `${Math.round(value)} €`;
}

function formatPercent(value: number): string {
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
}

function formatDate(value: string | null): string {
  const date = validDate(value);
  return date ? date.toLocaleDateString('fr-FR') : '—';
}
