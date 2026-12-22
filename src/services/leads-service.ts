// Leads

import { supabase } from '@/lib/supabase';
import type { Lead, LeadStatus } from '@/types';
import { getWorkspaceId } from '@/services/workspace';
import { isAcquisitionSource } from '@/features/leads/acquisition-source';
import { CLASSIC_FILTER, LP_FILTER, LP_PATH, SITE_EVENTS } from '@/features/leads/site-attribution';

export async function fetchLeads(params: {
  search?: string;
  source?: string;
  status?: string;
  /** Plusieurs statuts techniques reunis sous une etape metier. */
  statuses?: readonly LeadStatus[];
  assignedUserId?: string;
  /** Sans valeur, les archives sont exclues : c'est le point de l'archivage. */
  archives?: boolean;
  /** Affiche uniquement les leads arrivés avant ce nombre de jours. */
  plusVieuxQueJours?: number;
}): Promise<Lead[]> {
  const pageSize = 1_000;
  const results: Lead[] = [];

  // Le module unique contient maintenant aussi les dossiers Onify historiques.
  // On pagine donc jusqu au bout au lieu de couper silencieusement a 200.
  for (let from = 0; ; from += pageSize) {
    let query = supabase
      .from('leads')
      .select('*')
      // `arrive_le` et non `created_at` : pour un lead Meta, la date d'ecriture
      // en base n'est pas celle ou le prospect a rempli le formulaire.
      .order('arrive_le', { ascending: false })
      // Stabilise la pagination quand plusieurs dossiers Onify ont la meme date.
      .order('id', { ascending: false });

    query = params.archives
      ? query.not('archived_at', 'is', null)
      : query.is('archived_at', null);

    if (params.plusVieuxQueJours !== undefined) {
      const limite = new Date(Date.now() - params.plusVieuxQueJours * 86_400_000).toISOString();
      query = query.lt('arrive_le', limite);
    }

    if (params.search) {
      const s = params.search.trim();
      query = query.or(`first_name.ilike.%${s}%,last_name.ilike.%${s}%,phone.ilike.%${s}%,email.ilike.%${s}%,address.ilike.%${s}%,postal_code.ilike.%${s}%,city.ilike.%${s}%,intervention_address.ilike.%${s}%,intervention_postal_code.ilike.%${s}%,intervention_city.ilike.%${s}%,vehicle_registration.ilike.%${s}%,onify_reference.ilike.%${s}%`);
    }
    if (params.source === LP_FILTER || params.source === CLASSIC_FILTER) {
      query = query.eq('source', 'webhook')
        .eq('raw_payload->>source', 'site_web')
        .in('raw_payload->>event_type', SITE_EVENTS);
      query = params.source === LP_FILTER
        ? query.eq('raw_payload->>page_path', LP_PATH)
        : query.like('raw_payload->>page_path', '/%')
          .not('raw_payload->>page_path', 'like', '//%')
          .neq('raw_payload->>page_path', LP_PATH);
    } else if (params.source?.startsWith('acquisition:')) {
      const channel = params.source.slice('acquisition:'.length);
      if (isAcquisitionSource(channel)) {
        query = channel === 'meta' || channel === 'google_ads'
          ? query.or(`acquisition_source.eq.${channel},and(acquisition_source.is.null,source.eq.${channel})`)
          : query.eq('acquisition_source', channel);
      }
    } else if (params.source && params.source !== 'all') {
      query = query.eq('source', params.source);
    }
    if (params.statuses?.length) query = query.in('status', [...params.statuses]);
    else if (params.status && params.status !== 'all') query = query.eq('status', params.status);
    if (params.assignedUserId && params.assignedUserId !== 'all') query = query.eq('assigned_user_id', params.assignedUserId);

    const { data, error } = await query.range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const page = (data as Lead[] | null) ?? [];
    results.push(...page);
    if (page.length < pageSize) break;
  }

  return results;
}

export async function fetchLeadById(id: string): Promise<Lead | null> {
  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Lead | null;
}

export async function updateLeadStatus(id: string, status: string): Promise<{ error: string | null }> {
  const { error } = await supabase.from('leads').update({ status }).eq('id', id);
  return { error: error?.message ?? null };
}

/**
 * Change l'etape des fiches explicitement selectionnees.
 *
 * La relecture des identifiants mis a jour detecte une eventuelle ecriture
 * partielle (RLS, fiche supprimee entre-temps) au lieu d'afficher un faux
 * succes pour tout le lot.
 */
export async function changerStatutLeadsSelectionnes(
  leadIds: string[],
  status: LeadStatus,
): Promise<number> {
  if (leadIds.length === 0) return 0;

  const idsUniques = [...new Set(leadIds)];
  const { data, error } = await supabase
    .from('leads')
    .update({ status })
    .in('id', idsUniques)
    .is('archived_at', null)
    .select('id');

  if (error) throw new Error(error.message);
  const nombre = data?.length ?? 0;
  if (nombre !== idsUniques.length) {
    throw new Error(
      `${nombre} fiche(s) modifiée(s) sur ${idsUniques.length}. Actualisez la liste avant de réessayer.`,
    );
  }
  return nombre;
}

export async function updateLead(id: string, updates: Partial<Lead>): Promise<{ error: string | null }> {
  const requete = supabase.from('leads').update(updates).eq('id', id);
  const equipementsModifies = 'has_adas_camera' in updates || 'has_rain_sensor' in updates;
  if (equipementsModifies) {
    const { data, error } = await requete.select('status, has_adas_camera, has_rain_sensor').maybeSingle();
    if (error) return { error: error.message };
    if (!data) return { error: 'Cette fiche n’a pas pu être modifiée. Actualisez la page et vérifiez vos droits.' };
    if (
      ('has_adas_camera' in updates && data.has_adas_camera !== updates.has_adas_camera) ||
      ('has_rain_sensor' in updates && data.has_rain_sensor !== updates.has_rain_sensor)
    ) return { error: 'Les options du pare-brise n’ont pas été enregistrées. Actualisez la fiche avant de réessayer.' };
    if (updates.status && data.status !== updates.status) {
      return { error: 'Cette étape n’a pas été appliquée. Actualisez la fiche avant de réessayer.' };
    }
    return { error: null };
  }
  if (!updates.status) {
    const { error } = await requete;
    return { error: error?.message ?? null };
  }

  const { data, error } = await requete.select('status').maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: 'Cette fiche n’a pas pu être modifiée. Actualisez la page et vérifiez vos droits.' };
  if (data.status !== updates.status) {
    return { error: 'Cette étape n’a pas été appliquée. Actualisez la fiche avant de réessayer.' };
  }
  return { error: null };
}

export async function createLead(lead: Partial<Lead>): Promise<{ error: string | null; lead: Lead | null }> {
  const wsId = await getWorkspaceId();
  const { data, error } = await supabase
    .from('leads')
    .insert({ ...lead, workspace_id: wsId, source: lead.source ?? 'manual' })
    .select('*')
    .maybeSingle();
  if (error) return { error: error.message, lead: null };
  return { error: null, lead: data as Lead };
}

export async function checkDuplicateLead(lead: {
  phone?: string | null;
  email?: string | null;
  vehicle_registration?: string | null;
  excludeId?: string;
}): Promise<{ field: string; count: number }[]> {
  const duplicates: { field: string; count: number }[] = [];
  const conditions: string[] = [];
  if (lead.phone) conditions.push(`phone.eq.${lead.phone}`);
  if (lead.email) conditions.push(`email.eq.${lead.email}`);
  if (lead.vehicle_registration) conditions.push(`vehicle_registration.eq.${lead.vehicle_registration}`);
  if (conditions.length === 0) return duplicates;

  let query = supabase.from('leads').select('id, phone, email, vehicle_registration').or(conditions.join(','));
  if (lead.excludeId) query = query.neq('id', lead.excludeId);

  const { data } = await query;
  if (!data) return duplicates;

  if (lead.phone && data.some((d) => d.phone === lead.phone)) {
    duplicates.push({ field: 'phone', count: data.filter((d) => d.phone === lead.phone).length });
  }
  if (lead.email && data.some((d) => d.email === lead.email)) {
    duplicates.push({ field: 'email', count: data.filter((d) => d.email === lead.email).length });
  }
  if (lead.vehicle_registration && data.some((d) => d.vehicle_registration === lead.vehicle_registration)) {
    duplicates.push({ field: 'vehicle_registration', count: data.filter((d) => d.vehicle_registration === lead.vehicle_registration).length });
  }
  return duplicates;
}

export async function seedDemoLeads(): Promise<{ count: number; error: string | null }> {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return { count: 0, error: 'Not authenticated' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('workspace_id')
    .eq('id', userId)
    .maybeSingle();

  if (!profile?.workspace_id) return { count: 0, error: 'No workspace found' };

  const { data, error } = await supabase.rpc('seed_demo_leads', {
    p_workspace_id: profile.workspace_id,
  });

  if (error) return { count: 0, error: error.message };
  return { count: data as number, error: null };
}

/**
 * Les autres interventions du meme client.
 *
 * Un client peut revenir : pare-brise en janvier, lunette arriere en juillet.
 * Chaque intervention est un lead distinct, tous rattaches au meme contact.
 */
export async function fetchInterventionsDuContact(
  contactId: string,
  saufLeadId: string
): Promise<Lead[]> {
  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .eq('contact_id', contactId)
    .neq('id', saufLeadId)
    .order('received_at', { ascending: false, nullsFirst: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as Lead[];
}

export type TypeDoublon = 'aucun' | 'doublon' | 'client_fidele';

export interface AnalyseDoublon {
  type: TypeDoublon;
  nb_autres?: number;
  lead_id?: string;
  statut?: string;
  jours?: number;
}

/**
 * Distingue un vrai doublon d'un client qui revient.
 *
 * Depuis que le modele est contact 1 -- N leads, deux leads sur le meme numero
 * sont souvent legitimes. Le calcul se fait en base : il exige la
 * normalisation du telephone, sans laquelle le format international et le
 * format national ne se rencontrent jamais.
 */
export async function analyserDoublon(params: {
  phone?: string | null;
  email?: string | null;
  excludeLeadId?: string | null;
}): Promise<AnalyseDoublon> {
  const workspaceId = await getWorkspaceId();
  const { data, error } = await supabase.rpc('analyser_doublon', {
    p_workspace_id: workspaceId,
    p_phone: params.phone ?? null,
    p_email: params.email ?? null,
    p_exclude_lead_id: params.excludeLeadId ?? null,
  });

  if (error) throw new Error(error.message);
  return data as AnalyseDoublon;
}

// ============ ARCHIVAGE ============

export interface CompteArchivables {
  total: number;
  jamais_contactes: number;
  deja_contactes: number;
  plus_ancien: string | null;
  plus_recent: string | null;
}

/** Ce que l'archivage emporterait, avant de le declencher. */
export async function compterLeadsArchivables(jours = 2): Promise<CompteArchivables> {
  const { data, error } = await supabase.rpc('compter_leads_archivables', { p_jours: jours });
  if (error) throw new Error(error.message);
  return data as CompteArchivables;
}

/**
 * Archive les leads plus anciens que `jours`.
 *
 * `inclureJamaisContactes` est a false par defaut : enterrer un lead qu'on n'a
 * jamais appele n'est pas du rangement, c'est renoncer a une affaire.
 */
export async function archiverLeadsAnciens(
  jours = 2,
  inclureJamaisContactes = false,
): Promise<number> {
  const { data, error } = await supabase.rpc('archiver_leads_anciens', {
    p_jours: jours,
    p_inclure_jamais_contactes: inclureJamaisContactes,
  });
  if (error) throw new Error(error.message);
  return (data as number) ?? 0;
}

export async function desarchiverLead(leadId: string): Promise<void> {
  const { error } = await supabase.rpc('desarchiver_lead', { p_lead: leadId });
  if (error) throw new Error(error.message);
}

/** Archive uniquement les lignes explicitement cochées par l'utilisateur. */
export async function archiverLeadsSelectionnes(leadIds: string[]): Promise<number> {
  if (leadIds.length === 0) return 0;
  const { data, error } = await supabase
    .from('leads')
    .update({ archived_at: new Date().toISOString() })
    .in('id', leadIds)
    .is('archived_at', null)
    .select('id');
  if (error) throw new Error(error.message);
  const nombre = data?.length ?? 0;
  if (nombre !== leadIds.length) {
    throw new Error(`${nombre} lead(s) archivé(s) sur ${leadIds.length}. Actualisez la liste avant de réessayer.`);
  }
  return nombre;
}

/** Restaure uniquement les archives explicitement cochées. */
export async function desarchiverLeadsSelectionnes(leadIds: string[]): Promise<number> {
  if (leadIds.length === 0) return 0;
  const { data, error } = await supabase
    .from('leads')
    .update({ archived_at: null })
    .in('id', leadIds)
    .not('archived_at', 'is', null)
    .select('id');
  if (error) throw new Error(error.message);
  const nombre = data?.length ?? 0;
  if (nombre !== leadIds.length) {
    throw new Error(`${nombre} lead(s) restauré(s) sur ${leadIds.length}. Actualisez la liste avant de réessayer.`);
  }
  return nombre;
}

// ============ SUPPRESSION ============
//
// Archiver est reversible, supprimer ne l'est pas. Les notes et les taches
// partent avec le lead (CASCADE) ; les appels, SMS, rendez-vous et dossiers
// survivent mais perdent leur lien (SET NULL).

export interface ImpactSuppression {
  leads: number;
  /** Detruits avec le lead. */
  notes: number;
  taches: number;
  /** Conserves, mais sans lien vers le lead. */
  communications: number;
  rendez_vous: number;
  dossiers: number;
}

/** Ce que vider les archives detruirait, avant de le faire. */
export async function impactSuppressionArchives(): Promise<ImpactSuppression> {
  const { data, error } = await supabase.rpc('impact_suppression_archives');
  if (error) throw new Error(error.message);
  return data as ImpactSuppression;
}

/** Ne porte que sur les leads deja archives : c'est un garde-fou volontaire. */
export async function supprimerLeadsArchives(): Promise<number> {
  const { data, error } = await supabase.rpc('supprimer_leads_archives');
  if (error) throw new Error(error.message);
  return (data as number) ?? 0;
}

/** Suppression d'un lead isole, pour le spam et les doublons evidents. */
export async function supprimerLead(leadId: string): Promise<void> {
  const { error } = await supabase.rpc('supprimer_lead', { p_lead: leadId });
  if (error) throw new Error(error.message);
}
