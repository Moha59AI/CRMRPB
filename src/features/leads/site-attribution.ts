import type { Lead } from '@/types';

export const LP_FILTER = 'site:lp';
export const LP_PATH = '/lp';
export const SITE_EVENTS = ['website_booking', 'website_contact'];

// Le site envoie le chemin canonique, sans paramètres. Le canal d’acquisition
// seul ne permet pas de retrouver la page des anciens formulaires.
export function isLpLead({ source, raw_payload: payload }: Pick<Lead, 'source' | 'raw_payload'>): boolean {
  return source === 'webhook'
    && payload?.source === 'site_web'
    && typeof payload.event_type === 'string'
    && SITE_EVENTS.includes(payload.event_type)
    && payload.page_path === LP_PATH;
}
