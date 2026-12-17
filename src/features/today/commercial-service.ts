import { supabase } from '@/lib/supabase';
import type { AcquisitionSource } from '@/types';

export type GroupeCommercial = 'rappel' | 'nouveau' | 'planifier' | 'documents';
export type PeriodeCommerciale = 'semaine' | 'mois';
export interface ObjectifCommercial { id: string; nom: string; semaine: number; mois: number }
export interface LeadPrioritaire {
  id: string; nom: string; vehicule: string; source: AcquisitionSource; telephone: string | null;
  onify_id: string | null; groupe: GroupeCommercial; rang: number; taille: number; next_action_at: string | null; note: string | null;
}
export interface RendezVousCommercial {
  onify_id: string; lead_id: string | null; nom: string; vehicule: string; source: AcquisitionSource;
  start_time: string; booked_on: string; advisor_id: string | null; par_defaut: boolean; pose_on: string | null; facture_le?: string;
}
export interface IndicateursCommerciaux { recus: number; joints: number; poses: number; rdv: RendezVousCommercial[]; factures: RendezVousCommercial[] }
export interface AccueilCommercialData {
  advisor_par_defaut: string | null; equipe: ObjectifCommercial[]; file: LeadPrioritaire[]; semaine: IndicateursCommerciaux;
  mois: IndicateursCommerciaux; a_attribuer: RendezVousCommercial[];
}
export const CLE_COMMERCIALE = ['accueil-commercial'] as const;

export async function fetchAccueilCommercial(advisorId: string | null = null): Promise<AccueilCommercialData> {
  const { data, error } = await supabase.rpc('accueil_commercial_facture', { p_advisor: advisorId });
  if (error || !data) throw new Error(error?.message ?? 'Accès commercial indisponible');
  return data as AccueilCommercialData;
}

export async function setObjectifCommercial(workspaceId: string, advisorId: string, semaine: number, mois: number) {
  const { error } = await supabase.from('commercial_objectifs').upsert({
    workspace_id: workspaceId, advisor_id: advisorId, semaine, mois,
  }, { onConflict: 'workspace_id,advisor_id' }).select('advisor_id').single();
  if (error) throw new Error(error.message);
}

export async function setAttributionCommerciale(workspaceId: string, onifyId: string, advisorId: string, bookedOn: string | null) {
  if (!advisorId) {
    const { error } = await supabase.from('commercial_rdv_attributions').delete().eq('workspace_id', workspaceId).eq('onify_id', onifyId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from('commercial_rdv_attributions').upsert({
      workspace_id: workspaceId, onify_id: onifyId, advisor_id: advisorId, booked_on: bookedOn,
    }, { onConflict: 'workspace_id,onify_id' }).select('onify_id').single();
    if (error) throw new Error(error.message);
  }
}

export async function setConseillerParDefaut(workspaceId: string, advisorId: string) {
  if (!advisorId) {
    const { error } = await supabase.from('commercial_rdv_defaut').delete().eq('workspace_id', workspaceId);
    if (error) throw new Error(error.message);
    return;
  }
  const { error } = await supabase.from('commercial_rdv_defaut')
    .upsert({ workspace_id: workspaceId, advisor_id: advisorId }, { onConflict: 'workspace_id' })
    .select('advisor_id').single();
  if (error) throw new Error(error.message);
}
