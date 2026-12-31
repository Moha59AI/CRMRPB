import type { Communication, Profile } from '@/types';

export function recordingStatus(
  c: Communication, profile: Profile | null, actor: Profile | null, impersonating: boolean,
): 'pending' | 'ready' | 'expired' | null {
  if (impersonating || profile?.role !== 'admin' || actor?.role !== 'admin'
    || profile.id !== actor.id || profile.dans_zone_test || actor.dans_zone_test
    || c.workspace_id !== profile.workspace_id || c.workspace_id !== actor.workspace_id
    || !c.id || (!c.lead_id && !c.contact_id) || c.provider !== 'onoff'
    || (c.type !== 'call_inbound' && c.type !== 'call_outbound') || c.status !== 'answered') {
    return null;
  }
  const status = c.onoff_recording_status;
  return status === 'pending' || status === 'ready' || status === 'expired' ? status : null;
}

export type RecordingError = 'pending' | 'missing' | 'expired' | 'unavailable' | 'forbidden';

// Uniquement sur demande. Le serveur vérifie à nouveau les droits et l'association à une fiche.
export async function loadOnoffRecording(
  supabaseUrl: string, anonKey: string, token: string, communicationId: string,
  signal: AbortSignal, request = fetch,
): Promise<Blob | RecordingError> {
  const response = await request(`${supabaseUrl}/functions/v1/onoff-recording`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ communication_id: communicationId }),
    signal,
    cache: 'no-store',
    redirect: 'error',
  });
  if (response.status === 401 || response.status === 403) return 'forbidden';
  if (!response.ok) return 'unavailable';
  const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (type === 'application/json') {
    const status = (await response.json())?.status;
    return status === 'pending' || status === 'missing' || status === 'expired' || status === 'forbidden'
      ? status : 'unavailable';
  }
  if (type !== 'application/octet-stream') return 'unavailable';
  const blob = await response.blob();
  if (!blob.size) return 'unavailable';
  const mime = response.headers.get('X-Audio-Type')?.split(';')[0].trim().toLowerCase();
  return blob.slice(0, blob.size, mime && /^audio\/[a-z0-9.+-]+$/.test(mime) ? mime : 'audio/mp4');
}
