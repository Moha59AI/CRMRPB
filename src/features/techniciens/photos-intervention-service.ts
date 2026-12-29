import { supabase } from '@/lib/supabase';

export type PhotoKind = 'avant' | 'apres' | 'kilometrage';
export const photoKey = (appointmentId: string) => ['photos-intervention-pilote', appointmentId];

async function preparePhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || !file.size || file.size > 24 * 1024 * 1024)
    throw Error('Choisis une photo de moins de 24 Mo.');
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error();
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(Error()), 'image/jpeg', 0.88);
    });
  } catch {
    throw Error('Photo illisible sur ce téléphone. Essaie une photo JPEG.');
  } finally { URL.revokeObjectURL(url); }
}

export async function uploadPilotPhoto(input: {
  workspaceId: string; appointmentId: string; actorId: string; kind: PhotoKind; file: File;
}) {
  const { workspaceId, appointmentId, actorId, kind, file } = input;
  // Re-encode: avoid retaining EXIF geolocation and the original filename.
  const blob = await preparePhoto(file);
  const id = crypto.randomUUID();
  const storage_path = [workspaceId, appointmentId, id + '.jpg'].join('/');
  const { error: rowError } = await supabase.from('intervention_photos').insert({
    id, workspace_id: workspaceId, appointment_id: appointmentId, taken_by: actorId,
    kind, storage_path, content_type: 'image/jpeg', size_bytes: blob.size,
  });
  if (rowError) throw Error('La photo n’a pas été ajoutée à la fiche.');
  const bucket = supabase.storage.from('intervention-photos');
  const { error } = await bucket.upload(storage_path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '60' });
  if (error) {
    await bucket.remove([storage_path]);
    await supabase.from('intervention_photos').delete().eq('id', id);
    throw Error('Envoi non confirmé. Tu peux reprendre la photo ou réessayer.');
  }
}
export async function listPilotPhotos(appointmentIds: string[], workspaceId?: string) {
  if (!appointmentIds.length) return [];
  let query = supabase.from('intervention_photos')
    .select('id,kind,storage_path,created_at').in('appointment_id', appointmentIds)
    .in('kind', ['avant','apres','kilometrage']);
  if (workspaceId) query = query.eq('workspace_id', workspaceId);
  const { data, error } = await query.order('created_at');
  if (error) throw error;
  return data ?? [];
}

/** Photo entry point for the everyday CRM. An explicit, existing appointment is
 * mandatory; a photo never creates an appointment or changes its status. */
export type PhotoAppointment = {
  id: string;
  workspace_id: string;
  lead_id: string | null;
  case_id: string | null;
  assigned_user_id: string | null;
  type: string;
  status: string;
  start_time: string;
  at_workshop?: boolean | null;
};

const PHOTO_APPOINTMENT_FIELDS = 'id,workspace_id,lead_id,case_id,assigned_user_id,type,status,start_time,at_workshop';

export function photoDossierAppointmentsKey(workspaceId: string, dossierId: string, actorId: string) {
  return ['photos-intervention-rdv', workspaceId, dossierId, actorId];
}

export async function listPhotoAppointments(workspaceId: string, dossierId: string): Promise<PhotoAppointment[]> {
  const [direct, cases] = await Promise.all([
    supabase.from('appointments').select(PHOTO_APPOINTMENT_FIELDS)
      .eq('workspace_id', workspaceId).eq('lead_id', dossierId).eq('type', 'intervention'),
    supabase.from('windscreen_cases').select('id').eq('workspace_id', workspaceId).eq('lead_id', dossierId),
  ]);
  if (direct.error || direct.data === null || cases.error || cases.data === null)
    throw Error('Impossible de charger les rendez-vous de cette fiche.');
  const caseIds = cases.data.map(row => row.id);
  // A direct lead ID wins. Fall back only to a verified case ID when the
  // appointment has no lead ID, never to a approximate name or date.
  const linked = caseIds.length ? await supabase.from('appointments').select(PHOTO_APPOINTMENT_FIELDS)
    .eq('workspace_id', workspaceId).is('lead_id', null).in('case_id', caseIds).eq('type', 'intervention')
    : { data: [], error: null };
  if (linked.error || linked.data === null) throw Error('Impossible de vérifier les rendez-vous rattachés au dossier.');
  return [...new Map([...direct.data, ...linked.data].map(row => [row.id, row])).values()]
    .sort((a, b) => b.start_time.localeCompare(a.start_time) || a.id.localeCompare(b.id));
}

export function canReadPhotoAppointment(
  appointment: PhotoAppointment, actor: { id: string; workspace_id: string; role: string },
) {
  return appointment.workspace_id === actor.workspace_id && appointment.type === 'intervention'
    && (['admin', 'manager', 'advisor'].includes(actor.role)
      || (actor.role === 'technician' && appointment.assigned_user_id === actor.id));
}

export function canUploadPhotoAppointment(
  appointment: PhotoAppointment, actor: { id: string; workspace_id: string; role: string },
) {
  return canReadPhotoAppointment(appointment, actor) && !!(appointment.lead_id || appointment.case_id)
    && ['scheduled', 'confirmed', 'completed'].includes(appointment.status)
    && ['admin', 'manager', 'advisor', 'technician'].includes(actor.role);
}

/** Re-read the exact appointment before sending a file. RLS and the private
 * storage policies still make the authoritative access decision. */
export async function uploadInterventionPhoto(input: {
  appointmentId: string; expectedLeadId: string | null; expectedCaseId: string | null; actor: { id: string; workspace_id: string; role: string };
  kind: PhotoKind; file: File;
}) {
  const { appointmentId, expectedLeadId, expectedCaseId, actor, kind, file } = input;
  if (!expectedLeadId && !expectedCaseId) throw Error('Aucun dossier rattaché à ce rendez-vous.');
  const exact = supabase.from('appointments').select(PHOTO_APPOINTMENT_FIELDS)
    .eq('workspace_id', actor.workspace_id).eq('id', appointmentId).eq('type', 'intervention');
  const { data, error } = await (expectedLeadId ? exact.eq('lead_id', expectedLeadId)
    : exact.is('lead_id', null).eq('case_id', expectedCaseId!)).maybeSingle();
  if (error || !data || !canUploadPhotoAppointment(data, actor))
    throw Error('Ce rendez-vous ne permet plus d’ajouter des photos. Vérifie la fiche du planning.');
  await uploadPilotPhoto({ workspaceId: actor.workspace_id, appointmentId, actorId: actor.id, kind, file });
}
