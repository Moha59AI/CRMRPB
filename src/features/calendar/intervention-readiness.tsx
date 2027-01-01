import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';
import type { Appointment } from '@/types';
import { accordLabel, receptionLabel, workStatusConflict, type WorkStatus } from './readiness-status';

export function InterventionReadiness({ appointment }: { appointment: Appointment }) {
  const { profile, user } = useAuth();
  const accessible = !!profile && !!user && profile.workspace_id === appointment.workspace_id;
  const proof = useQuery({
    queryKey: ['intervention-readiness', appointment.workspace_id, user?.id, profile?.id, appointment.id, appointment.case_id, appointment.lead_id],
    enabled: accessible && !!(appointment.case_id || appointment.lead_id),
    queryFn: async () => {
      // RLS reste inchangée. Aucun rapprochement approximatif entre dossiers.
      const fields = 'onify_status_code, onify_work_status_code, onify_synced_at';
      const [c, l] = await Promise.all([
        appointment.case_id ? supabase.from('windscreen_cases').select('lead_id, ' + fields)
          .eq('workspace_id', appointment.workspace_id).eq('id', appointment.case_id).maybeSingle() : null,
        appointment.lead_id ? supabase.from('leads').select(fields)
          .eq('workspace_id', appointment.workspace_id).eq('id', appointment.lead_id).maybeSingle() : null,
      ]);
      if (c?.error || l?.error) throw new Error('Vérification indisponible');
      const linkedCase = c?.data as (WorkStatus & { lead_id: string | null }) | null | undefined;
      const lead = l?.data as WorkStatus | null | undefined;
      // Si un dossier est explicitement rattaché, ne pas substituer un autre lead.
      const conflict = !!(appointment.case_id && appointment.lead_id && linkedCase &&
        (linkedCase.lead_id !== appointment.lead_id ||
          workStatusConflict(linkedCase, lead)));
      const source = appointment.case_id ? linkedCase : lead;
      return { label: accordLabel(source, conflict), syncedAt: !conflict ? source?.onify_synced_at : null };
    },
    staleTime: 30_000,
  });
  const result = accessible && !proof.isError && !proof.isPending ? proof.data : undefined;
  return <div className="mt-3 space-y-2 border-t border-border pt-3 text-xs">
    <div className="flex items-start justify-between gap-2"><span className="text-muted-foreground">Réception</span><span className="text-right font-medium">{receptionLabel}</span></div>
    <div className="flex items-start justify-between gap-2"><span className="text-muted-foreground">Accord travaux</span><span className="text-right font-medium">{result?.label ?? 'Accord non vérifié'}</span></div>
    {result?.syncedAt && <p className="text-right text-muted-foreground">Synchro Onify : {new Date(result.syncedAt).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}</p>}
    <p className="text-muted-foreground">Couverture BDG et montant : non vérifiés dans cette vue.</p>
    <p className="text-muted-foreground">Indications de suivi, sans validation automatique ni blocage de l’intervention.</p>
  </div>;
}
