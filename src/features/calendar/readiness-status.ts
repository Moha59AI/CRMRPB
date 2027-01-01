export type WorkStatus = { onify_status_code?: string | null; onify_work_status_code: string | null; onify_synced_at: string | null };
export const commandeLabel = (ordered?: boolean | null) =>
  ordered === true ? 'Commande cochée (CRM)' : 'Commande non renseignée';
export const receptionLabel = 'Réception du vitrage non vérifiée';

export function accordLabel(source: WorkStatus | null | undefined, contradictory = false): string {
  if (!source?.onify_synced_at || contradictory) return 'Accord non vérifié';
  // Statut du dossier et statut des travaux sont deux champs Onify distincts.
  if (source.onify_status_code === 'annule') return 'Dossier annulé (Onify) · Accord non vérifié';
  switch (source.onify_work_status_code) {
    case 'travaux_autorises': return 'Travaux autorisés (Onify)';
    case 'travaux_en_attente': return 'Travaux en attente (Onify)';
    case 'verif_bdg_en_cours': return 'BDG en vérification (Onify)';
    default: return 'Accord non vérifié';
  }
}

// Un statut d'annulation contradictoire empêche d'afficher un accord positif.
export function workStatusConflict(linkedCase: WorkStatus, lead: WorkStatus | null | undefined): boolean {
  if (!lead) return false;
  return !!((lead.onify_work_status_code && linkedCase.onify_work_status_code !== lead.onify_work_status_code)
    || (lead.onify_status_code === 'annule' && linkedCase.onify_status_code !== 'annule')
    || (linkedCase.onify_status_code === 'annule' && lead.onify_status_code && lead.onify_status_code !== 'annule'));
}

export function evidenceLabel(count: number | undefined, error = false): string {
  if (error || count === undefined) return 'Non vérifié';
  return count > 0 ? 'Enregistrée(s) dans CRM' : 'Aucune photo enregistrée';
}
