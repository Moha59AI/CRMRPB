import type { UserRole } from '@/types';

/**
 * Application de MATRICE-ROLES.md cote interface.
 *
 * Ce fichier ne protege rien : il evite de proposer une action qui sera de
 * toute facon refusee en base. La securite reelle vit dans les politiques RLS
 * et dans les fonctions SQL, atteignables directement avec la cle anon.
 */

/** Roles autorises par chemin. Un chemin absent est ouvert a tous les roles. */
export const ROLES_PAR_CHEMIN: Record<string, UserRole[]> = {
  '/today': ['admin', 'manager', 'advisor', 'accountant'],
  '/leads': ['admin', 'manager', 'advisor'],
  '/relances': ['admin', 'manager', 'advisor'],
  '/commercial': ['admin', 'manager'],
  '/tasks': ['admin', 'manager', 'advisor'],
  '/follow-up': ['admin', 'manager', 'advisor'],
  '/contacts': ['admin', 'manager', 'advisor', 'accountant'],
  '/interventions': ['admin', 'manager', 'advisor', 'technician'],
  '/atelier': ['admin', 'manager', 'advisor', 'technician'],
  '/clients': ['admin', 'manager', 'advisor', 'accountant'],
  '/cases': ['admin', 'manager', 'advisor', 'accountant', 'technician'],
  '/calendar': ['admin', 'manager', 'advisor', 'technician'],
  '/calendar/techniciens': ['admin', 'manager', 'technician'],
  '/marketing': ['admin', 'manager', 'advisor'],
  '/campaigns': ['admin', 'manager', 'advisor'],
  '/communications': ['admin', 'manager', 'advisor'],
  '/emails': ['admin', 'manager', 'advisor'],
  '/formation': ['admin', 'advisor'],
  '/formation/resultats': ['admin'],
  '/workflows': ['admin', 'manager', 'advisor'],
  '/billing': ['admin', 'manager', 'accountant'],
  '/finance': ['admin', 'manager', 'accountant'],
  '/finance/fournisseurs': ['admin', 'manager', 'accountant'],
  '/finance/rapprochement': ['admin', 'manager', 'accountant'],
  '/outils/masquer-prix': ['admin', 'manager', 'accountant'],
  '/settings': ['admin', 'manager'],
  '/settings/integrations': ['admin'],
  '/settings/integrations/meta': ['admin'],
  '/settings/integrations/google': ['admin'],
  '/settings/integrations/onify': ['admin'],
  '/settings/integrations/email': ['admin'],
  '/settings/integrations/ai': ['admin'],
  '/settings/webhooks': ['admin'],
  '/settings/insurers': ['admin', 'manager'],
  '/settings/relances': ['admin', 'manager'],
  '/settings/objectifs-commerciaux': ['admin'],
  '/settings/offres': ['admin'],
  '/settings/couleurs-leads': ['admin', 'manager'],
  '/settings/documents': ['admin', 'manager'],
  '/settings/users': ['admin'],
};

/**
 * Poste de travail du conseiller.
 *
 * Une liste blanche explicite evite qu'un nouveau module administratif soit
 * expose par defaut. Les chemins de fiches sont inclus : Leads, Taches et
 * Relances ouvrent tous un dossier sous `/interventions/:leadId`.
 */
export const CHEMINS_CONSEILLER: readonly string[] = [
  '/today',
  '/relances',
  '/leads',
  '/tasks',
  '/follow-up',
  '/interventions',
  '/contacts',
  '/clients',
  '/calendar',
  '/communications',
  '/emails',
  '/formation',
  '/glass',
  '/cases',
];

/**
 * Modules qui n'existent que dans l'espace de donnees fictives.
 *
 * Une experimentation ne doit pas apparaitre dans le CRM du quotidien tant
 * qu'elle n'a pas ete validee : ni dans la navigation, ni par son adresse.
 * La liste est ici parce que les trois filtres -- garde de route, barre
 * laterale, barre d'onglets -- passent tous par `cheminAutorise`. Une regle
 * recopiee a trois endroits finirait par diverger.
 */
export const CHEMINS_ZONE_TEST: readonly string[] = ['/atelier', '/calendar/techniciens'];

export function estCheminZoneTest(chemin: string): boolean {
  return CHEMINS_ZONE_TEST.some((c) => chemin === c || chemin.startsWith(c + '/'));
}

/**
 * Le chemin le plus specifique l'emporte : /settings/webhooks est reserve aux
 * administrateurs meme si /settings est ouvert aux responsables.
 *
 * `dansZoneTest` vaut `false` par defaut : un appelant qui oublie de le
 * transmettre cache l'experimentation au lieu de l'exposer.
 */
export function cheminAutorise(
  chemin: string,
  role: UserRole | null,
  dansZoneTest = false,
): boolean {
  if (!role) return false;
  if ((chemin === '/calendar/techniciens' || chemin.startsWith('/calendar/techniciens/')) &&
      !['admin', 'manager', 'technician'].includes(role)) return false;
  if (!dansZoneTest && estCheminZoneTest(chemin)) return false;

  // Le compte technicien est un accès planning, pas un accès CRM allégé.
  // Cette liste blanche doit précéder la règle générale : les chemins absents
  // de la matrice sont normalement ouverts, ce qui exposerait notamment
  // Aujourd'hui ou de futurs modules ajoutés plus tard.
  if (role === 'technician') {
    return chemin === '/calendar' || chemin.startsWith('/calendar/');
  }

  // Le conseiller dispose de tout le parcours commercial, mais ne doit pas
  // heriter automatiquement de la finance, du marketing, des automatisations
  // ou des reglages lorsqu'un nouveau chemin est ajoute au CRM.
  if (role === 'advisor') {
    return CHEMINS_CONSEILLER.some((c) => chemin === c || chemin.startsWith(c + '/'));
  }

  const correspondances = Object.keys(ROLES_PAR_CHEMIN)
    .filter((p) => chemin === p || chemin.startsWith(p + '/'))
    .sort((a, b) => b.length - a.length);

  if (correspondances.length === 0) return true;
  return ROLES_PAR_CHEMIN[correspondances[0]].includes(role);
}

/** Premier ecran accessible, pour rediriger sans boucler. */
export function accueilDuRole(role: UserRole | null): string {
  switch (role) {
    case 'accountant': return '/billing';
    case 'technician': return '/calendar';
    default: return '/today';
  }
}

export const peutGererIntegrations = (r: UserRole | null) => r === 'admin';
export const peutVoirSecrets = (r: UserRole | null) => r === 'admin';
export const peutGererUtilisateurs = (r: UserRole | null) => r === 'admin';
export const peutSupprimer = (r: UserRole | null) => r === 'admin' || r === 'manager';
