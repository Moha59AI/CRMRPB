import type { Lead } from '@/types';

export const LP_FILTER = 'site:lp';
export const CLASSIC_FILTER = 'site:classic';
export const LP_PATH = '/lp';
export const SITE_EVENTS = ['website_booking', 'website_contact'];
export const sitePageLabels = { lp: 'Page /lp', classic: 'Site classique', unknown: 'Page inconnue' };
export type SitePage = keyof typeof sitePageLabels;

// La page de saisie est indépendante du canal commercial. Un ancien formulaire
// sans chemin ou un appel classé Google Ads ne prouve pas une visite de /lp.
export function sitePage({ source, raw_payload: payload }: Pick<Lead, 'source' | 'raw_payload'>): SitePage | null {
  if (source !== 'webhook' || payload?.source !== 'site_web'
      || typeof payload.event_type !== 'string' || !SITE_EVENTS.includes(payload.event_type)) return null;

  const path = payload.page_path;
  if (typeof path !== 'string' || !/^\/(?!\/)[^\s?#]*$/.test(path)) return 'unknown';
  return path === LP_PATH ? 'lp' : 'classic';
}
