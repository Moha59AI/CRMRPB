/** Keep the series bounded on a phone and send one image at a time. */
export const PHOTO_SERIES_MAX = 20;
export const PHOTO_SERIES_MAX_BYTES = 24 * 1024 * 1024;

export type PhotoBatchResult = { saved: number; failed: File[]; errors: string[] };

export function photoFrameSize(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1)
    throw Error('La caméra n’est pas encore prête.');
  const scale = Math.min(1, 2400 / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function eligibleSeriesFiles(files: File[], currentCount: number) {
  if (files.length > PHOTO_SERIES_MAX - currentCount)
    throw Error(`La série est limitée à ${PHOTO_SERIES_MAX} photos. Enregistre-la avant d’en ajouter d’autres.`);
  if (files.some(file => !file.type.startsWith('image/') || !file.size || file.size > PHOTO_SERIES_MAX_BYTES))
    throw Error('Choisis uniquement des photos de moins de 24 Mo.');
  return files;
}

/** Never silently skip or retry a file: return the failed files to the series. */
export async function uploadPhotoBatch(
  files: File[],
  upload: (file: File) => Promise<void>,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<PhotoBatchResult> {
  const failed: File[] = [];
  const errors: string[] = [];
  let saved = 0;
  for (let i = 0; i < files.length; i++) {
    try {
      await upload(files[i]);
      saved++;
    } catch (error) {
      failed.push(files[i]);
      errors.push(error instanceof Error ? error.message : 'Envoi non confirmé.');
    }
    onProgress(i + 1, files.length);
  }
  return { saved, failed, errors: [...new Set(errors)] };
}
