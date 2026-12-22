import type { AcquisitionSource, LeadSource } from '@/types';

export const acquisitionSources = {
  google: {
    label: 'Google', description: 'Recherche Google ou fiche Google Business',
    color: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200',
    dot: 'bg-emerald-600 dark:bg-emerald-400',
  },
  website: {
    label: 'Site web', description: 'Formulaire du site classique',
    color: 'border-cyan-300 bg-cyan-50 text-cyan-900 dark:border-cyan-700 dark:bg-cyan-950 dark:text-cyan-200',
    dot: 'bg-cyan-600 dark:bg-cyan-400',
  },
  google_ads: {
    label: 'Google Ads', description: 'Formulaire de la page /lp',
    color: 'border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-200',
    dot: 'bg-blue-600 dark:bg-blue-400',
  },
  meta: {
    label: 'Meta', description: 'Facebook ou Instagram',
    color: 'border-violet-300 bg-violet-50 text-violet-900 dark:border-violet-700 dark:bg-violet-950 dark:text-violet-200',
    dot: 'bg-violet-600 dark:bg-violet-400',
  },
  referral: {
    label: 'Parrainage', description: 'Recommandé par un client ou un proche',
    color: 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200',
    dot: 'bg-amber-600 dark:bg-amber-400',
  },
  unknown: {
    label: 'Source inconnue', description: 'Le client ne sait pas ou ne se souvient plus',
    color: 'border-gray-300 bg-gray-100 text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100',
    dot: 'bg-gray-500 dark:bg-gray-400',
  },
} satisfies Record<AcquisitionSource, { label: string; description: string; color: string; dot: string }>;

export const acquisitionSourceOptions = Object.keys(acquisitionSources) as AcquisitionSource[];

export function isAcquisitionSource(value: string): value is AcquisitionSource {
  return Object.prototype.hasOwnProperty.call(acquisitionSources, value);
}

export function displayAcquisitionSource(source: LeadSource, acquisition?: AcquisitionSource | null) {
  return acquisition ?? (source === 'google_ads' || source === 'meta' ? source : null);
}
