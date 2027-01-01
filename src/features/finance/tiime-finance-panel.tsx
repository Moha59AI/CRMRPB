import { useQuery } from '@tanstack/react-query';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/features/auth/auth-context';
import { calendarKey, type DateRange } from './financial-period';
import { summarizeTiime, type TiimeFinancePeriod } from './tiime-finance-model';

const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const labelDate = (date: string) => date.split('-').reverse().join('/');
const basisLabels = { HT: 'HT', TTC: 'TTC', net: 'net versé', unknown: 'base non confirmée' } as const;

async function fetchTiimePeriods(workspaceId: string, start: string | null, end: string): Promise<TiimeFinancePeriod[]> {
  // Consultation uniquement : ni écriture de paiement, ni synchronisation
  // automatique du compte bancaire, ni modification du registre fournisseur.
  let query = supabase.from('finance_tiime_periods').select(
    'period_start,period_end,imported_at,bank_received_ttc,bank_paid_ttc,bank_internal_received_ttc,bank_internal_paid_ttc,bank_receipts_verified,bank_outflows_verified,charge_breakdown,charges_complete',
  ).eq('workspace_id', workspaceId).lte('period_start', end).order('period_start', { ascending: true });
  if (start) query = query.gte('period_end', start);
  const result = await query;
  if (result.error) throw new Error('Données Tiime indisponibles');
  return (result.data as TiimeFinancePeriod[] | null) ?? [];
}

function Amount({ label, value }: {label: string; value: number | null}) {
  return <div className="min-w-0 rounded-xl bg-muted/40 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 break-words text-lg font-bold tabular-nums">{value === null ? 'Non renseigné' : eur.format(value)}</p></div>;
}

export function TiimeFinancePanel({ range, mode }: {range: DateRange; mode: 'bank' | 'charges'}) {
  const { user, profile } = useAuth();
  const authorized = Boolean(user?.id && profile?.workspace_id && ['admin', 'accountant'].includes(profile.role));
  const start = range.start ? calendarKey(range.start) : null;
  const end = calendarKey(range.end);
  const query = useQuery({
    queryKey: ['financial-tiime-periods', user?.id, profile?.id, profile?.role, profile?.workspace_id, start, end],
    queryFn: () => fetchTiimePeriods(profile!.workspace_id, start, end),
    enabled: authorized,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    staleTime: 30_000,
    gcTime: 0,
    retry: false,
  });
  const title = mode === 'bank' ? 'Banque · Tiime' : 'Charges de fonctionnement · Tiime';
  const summary = summarizeTiime(query.data ?? [], start, end);
  return <Card className="min-w-0 rounded-2xl border-border p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{mode === 'bank' ? 'Mouvements importés, distincts des règlements indiqués dans Onify' : 'Charges importées hors achats de vitrage ; bases de calcul distinctes'}</p>
      </div>
      <Badge variant="outline">Lecture seule</Badge>
    </div>
    {!authorized ? <p className="mt-4 text-xs text-muted-foreground">Réservé aux administrateurs et aux comptables.</p>
      : query.isPending ? <p className="mt-4 text-xs text-muted-foreground">Chargement des relevés Tiime…</p>
      : query.isError ? <p role="alert" className="mt-4 rounded-lg bg-muted/50 p-3 text-xs">Relevés Tiime non disponibles actuellement. Les données CRM restent affichées.</p>
      : summary.rows.length === 0 ? <p className="mt-4 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">{summary.overlaps ? 'Périodes de relevés en conflit : vérification nécessaire.' : summary.partialExcludedCount ? 'Aucun relevé agrégé entièrement inclus dans cette sélection. Choisir la période complète du relevé.' : 'Aucun relevé Tiime importé pour cette période ; ce n’est pas un montant nul.'}</p>
      : <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="secondary">{summary.fullRange ? 'Période couverte' : 'Couverture partielle · montants connus'}</Badge>
            <span className="text-muted-foreground">{summary.rows.length} relevé(s)</span>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">Dates des relevés : {summary.rows.map(row => `${labelDate(row.period_start)} au ${labelDate(row.period_end)}`).join(' ; ')}. {summary.partialExcludedCount > 0 && 'Relevés coupés par la sélection non additionnés.'}</p>
          {mode === 'bank' ? <>
            <div className="grid gap-2 sm:grid-cols-3">
              <Amount label="Entrées bancaires constatées" value={summary.received} />
              <Amount label="Sorties bancaires constatées" value={summary.paid} />
              <Amount label="Variation des flux constatés" value={summary.net} />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Amount label="Dont virements internes entrants identifiés" value={summary.internalReceived} />
              <Amount label="Dont virements internes sortants identifiés" value={summary.internalPaid} />
            </div>
            <p className="text-[11px] leading-5 text-muted-foreground">Flux bruts par date bancaire, pas le solde d’un compte ni le chiffre d’affaires. Les encaissements CRM ne sont pas ajoutés une deuxième fois. Aucun paiement individuel n’est marqué reçu.</p>
          </> : <>
            {summary.chargeRows.length ? <div className="divide-y divide-border">
              {summary.chargeRows.map(row => <div key={JSON.stringify([row.category, row.basis])} className="flex items-start justify-between gap-3 py-2 text-sm"><span className="min-w-0 break-words">{row.category}</span><span className="shrink-0 text-right font-semibold tabular-nums">{eur.format(row.amount)}<span className="block text-xs font-normal text-muted-foreground">{basisLabels[row.basis]}</span></span></div>)}
            </div> : <p className="text-xs text-muted-foreground">Aucun détail de charges renseigné dans les relevés ; montant inconnu.</p>}
            <p className="text-xs text-muted-foreground">{summary.chargesComplete ? 'Catégories de charges couvertes selon le relevé importé.' : 'Charges partielles / à vérifier.'} Ni les montants HT, TTC et nets ni les flux bancaires globaux ne sont additionnés entre eux pour calculer un bénéfice.</p>
          </>}
          <p className="text-[11px] text-muted-foreground">Import le plus récent : {new Date(summary.rows.map(row => row.imported_at).sort().at(-1)!).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}. Source : Tiime.</p>
        </div>}
  </Card>;
}
