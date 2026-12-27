import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle, ArrowDownRight, ArrowUpRight, Banknote, CalendarClock,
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { Invoice, OnifyCreditNote } from '@/types';
import { AccountingConsolidatedSection } from './accounting-consolidated-section';
import { fetchFinancialDashboardData, type FinancialDashboardData } from './financial-dashboard-service';

import { calendarDaysBetween, calendarKey, displayCalendarDate, financialCalendarDate, inFinancialRange, periodLabels, periodRange, validCustomPeriod, type DateRange, type FinancialPeriod, type FinancialSelection } from './financial-period';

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
  facture: { label: 'Facturé', color: 'hsl(var(--primary))' },
  encaisse: { label: 'Encaissé', color: 'hsl(var(--done))' },
  avoirs: { label: 'Avoirs', color: 'hsl(var(--urgent))' },
} satisfies ChartConfig;

export function FinancialDashboardPage() {
  const [selection, setSelection] = useState<FinancialSelection>({ period: 'year' });
  const [choice, setChoice] = useState<FinancialPeriod>('year');
  const currentRange = periodRange(selection);
  const today = calendarKey(financialCalendarDate(new Date())!);
  const [customStart, setCustomStart] = useState(today);
  const [customEnd, setCustomEnd] = useState(today);
  const customValid = validCustomPeriod(customStart, customEnd, today);
  function choosePeriod(value: FinancialPeriod) {
    setChoice(value);
    if (value === 'custom') {
      setCustomStart(calendarKey(currentRange.start ?? currentRange.end));
      setCustomEnd(calendarKey(currentRange.end));
    } else setSelection({ period: value });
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
        title="Pilotage financier"
        description="Chiffre d'affaires, encaissements, marge et risque client"
        action={
          <div className="flex items-center gap-2">
            <Button variant="outline" className="hidden rounded-full sm:inline-flex" onClick={() => view && exportFinancialCsv(view)} disabled={!view}>
              <Download className="mr-2 h-4 w-4" />
              Exporter
            </Button>
            <Select value={choice} onValueChange={(value) => choosePeriod(value as FinancialPeriod)}>
              <SelectTrigger aria-label="Période financière" className="h-9 w-[220px] max-w-full rounded-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(periodLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" size="icon" className="rounded-full" onClick={() => void refetch()} disabled={isFetching} aria-label="Actualiser">
              <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
            </Button>
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <div className="gutter-x mx-auto max-w-[1500px] space-y-5 py-4 sm:py-6">
          <Card className="space-y-3 rounded-xl border border-border p-3 sm:p-4">
            {choice === 'custom' && (
              <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <label className="space-y-1 text-sm font-medium" htmlFor="finance-start">Date de début
                  <Input id="finance-start" type="date" lang="fr-FR" value={customStart} max={customEnd || today} onChange={(e) => setCustomStart(e.target.value)} />
                </label>
                <label className="space-y-1 text-sm font-medium" htmlFor="finance-end">Date de fin
                  <Input id="finance-end" type="date" lang="fr-FR" value={customEnd} min={customStart} max={today} onChange={(e) => setCustomEnd(e.target.value)} />
                </label>
                <Button disabled={!customValid} onClick={() => setSelection({ period: 'custom', start: customStart, end: customEnd })}>Appliquer</Button>
              </div>
            )}
            {choice === 'custom' && !customValid && <p role="alert" className="text-xs text-urgent">Choisis deux dates valides, dans l’ordre et au plus tard aujourd’hui.</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm" aria-live="polite">
              <span className="font-medium">Période affichée : {currentRange.start ? `${displayCalendarDate(currentRange.start)} au ${displayCalendarDate(currentRange.end)}` : `Toutes les données jusqu’au ${displayCalendarDate(currentRange.end)}`}</span>
              {currentRange.previousStart && currentRange.previousEnd && <span className="text-xs text-muted-foreground">Comparaison : {displayCalendarDate(currentRange.previousStart)} au {displayCalendarDate(currentRange.previousEnd)}</span>}
            </div>
            <p className="text-xs text-muted-foreground">Les indicateurs suivent les dates des factures et documents ; les encaissements connus des factures de la période ne constituent pas un relevé bancaire.</p>
          </Card>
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
          {view && <DashboardContent view={view} />}
          <p className="text-xs text-muted-foreground">Le relevé historique ci-dessous est figé au 08/09/2026 et indépendant du filtre de période ci-dessus.</p>
          <AccountingConsolidatedSection />
        </div>
      </div>
    </>
  );
}

function DashboardContent({ view }: { view: ReturnType<typeof buildView> }) {
  const {
    totals, previous, timeline, overdue, aging, collectionRate, quoteRate,
    estimatedDso, forecast, statuses, topCustomers, paymentMethods,
    insurerExposure, invoiceSources, quality,
  } = view;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={Receipt} label="CA facturé" value={euro.format(totals.billed)} detail={`${euro.format(totals.amountHt)} HT · ${integer.format(totals.invoiceCount)} factures`} trend={variation(totals.billed, previous?.billed)} />
        <MetricCard icon={Banknote} label="Encaissé connu" value={euro.format(totals.collected)} detail={`${formatPercent(collectionRate)} des factures aux règlements synchronisés`} trend={variation(totals.collected, previous?.collected)} tone="success" />
        <MetricCard icon={CalendarClock} label="À encaisser connu" value={euro.format(totals.outstanding)} detail={`${integer.format(totals.overdueCount)} facture${totals.overdueCount > 1 ? 's' : ''} en retard · hors sources à rapprocher`} tone={totals.overdueAmount > 0 ? 'danger' : 'neutral'} />
        <MetricCard icon={TrendingUp} label={totals.creditUnknownCount ? 'Marge brute provisoire HT' : 'Marge brute HT'} value={euro.format(totals.margin)} detail={`${formatPercent(ratio(totals.margin, totals.netRevenueHt))} du CA net HT connu`} trend={variation(totals.margin, previous?.margin)} tone={totals.margin >= 0 ? 'success' : 'danger'} />
        <MetricCard icon={Scale} label="Panier moyen facturé" value={euro.format(safeDivide(totals.billed, totals.invoiceCount))} detail={`${integer.format(totals.invoiceCount)} facture${totals.invoiceCount > 1 ? 's' : ''}`} trend={variation(safeDivide(totals.billed, totals.invoiceCount), previous ? safeDivide(previous.billed, previous.invoiceCount) : undefined)} />
        <MetricCard icon={CircleDollarSign} label="TVA collectée" value={euro.format(totals.vat)} detail={`${euro.format(totals.amountHt)} de chiffre d'affaires HT`} />
        <MetricCard icon={ShoppingCart} label="Achats fournisseurs" value={euro.format(totals.supplierPurchasesHt)} detail={`${euro.format(totals.supplierProvisionalHt)} engagés sur BL · ${euro.format(totals.supplierFinalHt)} finalisés`} />
        <MetricCard icon={WalletCards} label="Délai d'encaissement estimé" value={`${integer.format(Math.round(estimatedDso))} jours`} detail="Calculé uniquement sur les règlements synchronisés" tone={estimatedDso > 45 ? 'danger' : 'neutral'} />
        <MetricCard icon={Gift} label="Coût cadeaux" value={euro.format(totals.gifts)} detail={`${totals.draftCredits ? `${integer.format(totals.draftCredits)} avoir(s) en brouillon exclus` : 'Avoirs brouillons exclus'}`} />
      </div>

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

      {totals.overdueAmount > 0 && (
        <Alert className="border-urgent/30 bg-urgent-soft/40">
          <TriangleAlert className="h-4 w-4 text-urgent" />
          <AlertTitle>Encaissements à sécuriser</AlertTitle>
          <AlertDescription>
            {euro.format(totals.overdueAmount)} sont arrivés à échéance. Les factures les plus anciennes apparaissent plus bas pour prioriser les relances.
          </AlertDescription>
        </Alert>
      )}

      {(totals.supplierReviewCount > 0 || totals.supplierOutstandingTtc > 0) && (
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

      <Alert className="border-primary/20 bg-primary/5">
        <Scale className="h-4 w-4 text-primary" />
        <AlertTitle>{totals.creditUnknownCount ? 'Marge brute provisoire calculée sur les données connues' : 'Marge brute calculée à partir des données réelles'}</AlertTitle>
        <AlertDescription>
          CA net HT connu moins achats fournisseurs HT. Ce montant n’est pas le bénéfice net : salaires, loyer, publicité, frais bancaires, impôts et autres charges restent à déduire.
        </AlertDescription>
      </Alert>

      <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <Card className="rounded-xl border border-border p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Activité financière</h2>
              <p className="mt-1 text-xs text-muted-foreground">Factures, encaissements rattachés et avoirs sur la période</p>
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
          <p className="mt-3 text-[11px] text-muted-foreground">Pour les factures Onify sans date de règlement détaillée, l'encaissement est rattaché à la date de facture.</p>
        </Card>

        <Card className="rounded-xl border border-border p-5">
          <h2 className="text-sm font-semibold">Qualité des encaissements</h2>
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

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <FinancialStatementCard totals={totals} />
        <ForecastCard forecast={forecast} total={totals.outstanding} />
        <InvoiceStatusCard statuses={statuses} total={totals.billed} />
        <DataQualityCard quality={quality} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
        <OverdueTable rows={overdue} />
        <Card className="rounded-xl border border-border p-5">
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
            icon={Landmark}
            title="Origine des règlements"
            description="Moyens de paiement détaillés et montants consolidés"
            rows={paymentMethods}
            empty="Les règlements sont consolidés dans les factures Onify, sans détail de moyen de paiement."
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
    </>
  );
}

function FinancialStatementCard({ totals }: { totals: FinancialTotals }) {
  return (
    <Card className="rounded-xl border border-border p-5">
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
    <Card className="rounded-xl border border-border p-5">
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
    <Card className="rounded-xl border border-border p-5">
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
            <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', status.color)} style={{ width: `${Math.min(100, ratio(status.amount, total))}%` }} /></div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function DataQualityCard({ quality }: { quality: ReturnType<typeof buildQuality> }) {
  const totalIssues = quality.reduce((total, item) => total + item.count, 0);
  return (
    <Card className="rounded-xl border border-border p-5">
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
    <Card className="overflow-hidden rounded-xl border border-border">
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
    <Card className="rounded-xl border border-border p-5">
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
    <Card className="rounded-xl border border-border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg', tone === 'danger' ? 'bg-urgent-soft text-urgent' : tone === 'success' ? 'bg-done-soft text-done' : 'bg-primary/10 text-primary')}>
          <Icon className="h-4 w-4" />
        </div>
        {trend !== undefined && <TrendBadge value={trend} />}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums tracking-tight">{value}</p>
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
    <Card className="overflow-hidden rounded-xl border border-border">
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
  const quotes = data.quotes.filter((item) => inFinancialRange(item.created_at, range.start, range.end));
  const gifts = data.gifts.filter((item) => inFinancialRange(item.given_at ?? item.created_at, range.start, range.end));
  const payments = data.payments.filter((item) => inFinancialRange(item.payment_date, range.start, range.end));
  const invoicesWithDetailedPayments = new Set(data.payments.map((payment) => payment.invoice_id).filter((id): id is string => Boolean(id)));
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

  const firstInvoiceDate = earliestCalendarDate(invoices.map((invoice) => invoice.issue_date));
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
      invoices,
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
    paymentMethods: buildPaymentMethods(invoices, payments, invoicesWithDetailedPayments),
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
  const activeInvoices = invoices.filter((invoice) => invoice.status !== 'cancelled');
  const paymentTrackedInvoices = activeInvoices.filter(hasCompletePaymentData);
  const paymentUnknownInvoices = activeInvoices.filter((invoice) => !hasCompletePaymentData(invoice));
  const creditUnknownInvoices = activeInvoices.filter((invoice) => invoice.credit_data_complete === false);
  const activeCredits = credits.filter((credit) => !String(credit.status ?? '').toLocaleLowerCase('fr-FR').includes('brouillon'));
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
    ...invoices.map((item) => item.issue_date),
    ...credits.map((item) => item.issue_date ?? item.created_at),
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
  for (const invoice of invoices.filter((item) => item.status !== 'cancelled')) {
    const date = financialCalendarDate(invoice.issue_date);
    if (!date) continue;
    const point = points.get(monthly ? monthKey(date) : dayKey(date));
    if (!point) continue;
    point.facture += numeric(invoice.amount_ttc);
    // Un paiement detaille donne la vraie date d'encaissement. Pour les
    // factures Onify qui n'en ont pas, le montant paye reste rattache a la
    // date de facture afin de ne pas disparaitre du graphique.
    if (hasCompletePaymentData(invoice) && !invoicesWithDetailedPayments.has(invoice.id)) {
      point.encaisse += numeric(invoice.amount_paid);
    }
  }
  for (const payment of payments) {
    const date = financialCalendarDate(payment.payment_date);
    if (!date) continue;
    const point = points.get(monthly ? monthKey(date) : dayKey(date));
    if (point) point.encaisse += numeric(payment.amount);
  }
  for (const credit of credits.filter((item) => !String(item.status ?? '').toLocaleLowerCase('fr-FR').includes('brouillon'))) {
    const date = financialCalendarDate(credit.issue_date ?? credit.created_at);
    if (!date) continue;
    const point = points.get(monthly ? monthKey(date) : dayKey(date));
    if (point) point.avoirs += numeric(credit.amount_ttc);
  }
  return [...points.values()];
}

function buildAging(invoices: Invoice[], now: Date) {
  const result = { upcoming: 0, days30: 0, days60: 0, over60: 0 };
  for (const invoice of invoices.filter((item) => item.status !== 'cancelled')) {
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
  for (const invoice of invoices.filter((item) => item.status !== 'cancelled')) {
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
    { status: 'draft', label: 'Brouillons', color: 'bg-muted-foreground' },
  ];
  const paymentUnknown = invoices.filter((invoice) => invoice.status !== 'cancelled' && !hasCompletePaymentData(invoice));
  return [
    {
      id: 'payment-unknown',
      label: 'Paiement à rapprocher',
      color: 'bg-due',
      count: paymentUnknown.length,
      amount: sum(paymentUnknown.map((invoice) => numeric(invoice.amount_ttc))),
    },
    ...definitions.map((definition) => {
      const rows = invoices.filter((invoice) => hasCompletePaymentData(invoice) && invoice.status === definition.status);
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
  for (const invoice of invoices.filter((item) => item.status !== 'cancelled')) {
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
  for (const credit of credits.filter((item) => !String(item.status ?? '').toLocaleLowerCase('fr-FR').includes('brouillon'))) {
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
  for (const invoice of invoices.filter((item) => item.status !== 'cancelled')) {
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
  for (const invoice of invoices.filter((item) => item.status !== 'cancelled' && numeric(item.insurance_amount) > 0)) {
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
  const active = invoices.filter((invoice) => invoice.status !== 'cancelled');
  const quality = [
    { label: 'Factures sans client', count: active.filter((invoice) => !invoice.contact_id).length },
    { label: 'Factures aux règlements non synchronisés', count: active.filter((invoice) => !hasCompletePaymentData(invoice)).length },
    { label: 'Factures aux avoirs non rapprochés', count: active.filter((invoice) => invoice.credit_data_complete === false).length },
    { label: 'Restes dus sans échéance', count: active.filter((invoice) => outstandingAmount(invoice) > 0 && !invoice.due_date).length },
    { label: 'Achats fournisseurs sans détail', count: supplierExpenses.filter((expense) => expense.items.length === 0).length },
    { label: 'Factures encore en brouillon', count: active.filter((invoice) => invoice.status === 'draft').length },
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
  const header = ['Facture', 'Source', 'Date', 'Client', 'Statut', 'Montant HT', 'TVA', 'Montant TTC', 'Encaissé', 'Reste dû', 'Marge estimée'];
  const rows = view.invoiceRows.map(({ invoice, contactName }) => [
    invoice.invoice_number,
    invoice.source_system ?? (invoice.onify_invoice_id ? 'onify' : 'crm'),
    formatDate(invoice.issue_date),
    contactName,
    invoice.status,
    numeric(invoice.amount_ht),
    Math.max(0, numeric(invoice.amount_ttc) - numeric(invoice.amount_ht)),
    numeric(invoice.amount_ttc),
    hasCompletePaymentData(invoice) ? numeric(invoice.amount_paid) : 'Non synchronisé',
    hasCompletePaymentData(invoice) ? outstandingAmount(invoice) : 'Non synchronisé',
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

function outstandingAmount(invoice: Invoice): number {
  // Une source sans detail de paiement contribue au CA facture, mais ne doit
  // jamais etre transformee artificiellement en impaye.
  if (!hasCompletePaymentData(invoice)) return 0;
  // Le statut metier est prioritaire : certaines anciennes factures Onify
  // payees conservent un reliquat technique qui ne doit pas devenir un impaye.
  if (invoice.status === 'paid' || invoice.status === 'cancelled') return 0;
  const stored = numeric(invoice.remaining_amount);
  if (stored > 0) return stored;
  return Math.max(0, numeric(invoice.amount_ttc) - numeric(invoice.amount_paid));
}

function hasCompletePaymentData(invoice: Invoice): boolean {
  return invoice.payment_data_complete !== false;
}

function isOverdue(invoice: Invoice, now: Date): boolean {
  if (invoice.status === 'paid' || invoice.status === 'cancelled' || outstandingAmount(invoice) <= 0) return false;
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
