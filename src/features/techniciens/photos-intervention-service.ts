import { supabase } from '@/lib/supabase';

export type PhotoKind = 'avant' | 'apres';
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
export async function listPilotPhotos(appointmentIds: string[]) {
  if (!appointmentIds.length) return [];
  const { data, error } = await supabase.from('intervention_photos')
    .select('id,kind,storage_path,created_at').in('appointment_id', appointmentIds)
    .in('kind', ['avant','apres']).order('created_at');
  if (error) throw error;
  return data ?? [];
}
