import {
  BellRing,
  CalendarDays,
  Users,
  TrendingUp,
  Workflow,
  Megaphone,
  MessagesSquare,
  Receipt,
  Settings,
  Shield,
  Webhook,
  LayoutDashboard,
  ChartNoAxesCombined,
  DatabaseZap,
  FileSearch,
  Files,
  WalletCards,
  PackageOpen,
  Mail,
  FileLock2,
  Link2,
  Wrench,
  Palette,
  Boxes,
  ListTodo,
  GraduationCap,
  Gift,
  Target,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  description: string;
}

export interface NavSection {
  titre: string;
  items: NavItem[];
}

/**
 * Navigation organisée par moment de la journée, pas par type d'objet.
 *
 * Le vocabulaire suit le métier : un **client** est une personne, un **lead**
 * est une intervention. Un client peut donc en avoir plusieurs — d'où
 * « Clients » et non « Contacts », qui laissait croire à un simple carnet
 * d'adresses sans lien avec les affaires.
 *
 * Onify enrichit directement Leads. Il n existe donc pas de module Glass
 * separe ni de seconde fiche a rechercher.
 */
export const navSections: NavSection[] = [
  {
    titre: 'Quotidien',
    items: [
      {
        label: 'Interventions',
        path: '/interventions',
        icon: Wrench,
        description: 'Où aller, quand, et comment s’y rendre',
      },
      {
        label: 'Atelier',
        path: '/atelier',
        icon: Boxes,
        description: 'Les interventions du jour, à leur poste',
      },
      {
        label: "Aujourd'hui",
        path: '/today',
        icon: LayoutDashboard,
        description: "Vue d'ensemble de la journée",
      },
      {
        label: 'Relances',
        path: '/relances',
        icon: BellRing,
        description: 'Ce qui attend une action',
      },
      {
        label: 'Tâches',
        path: '/tasks',
        icon: ListTodo,
        description: 'Rappels et demandes à traiter',
      },
      {
        label: 'Boîte mail',
        path: '/emails',
        icon: Mail,
        description: 'Emails reçus et envoyés',
      },
    ],
  },
  {
    titre: 'Commercial',
    items: [
      {
        label: 'Pilotage commercial',
        path: '/commercial',
        icon: ChartNoAxesCombined,
        description: 'Les appels, SMS et priorités de l’équipe',
      },
      {
        label: 'Leads',
        path: '/leads',
        icon: TrendingUp,
        description: 'Les interventions à traiter',
      },
      {
        label: 'Clients',
        path: '/contacts',
        icon: Users,
        description: 'Les clients et tout leur historique',
      },
      {
        label: 'Formation',
        path: '/formation',
        icon: GraduationCap,
        description: 'Quiz et validation des connaissances',
      },
    ],
  },
  {
    titre: 'Organisation',
    items: [
      {
        label: 'Agenda',
        path: '/calendar',
        icon: CalendarDays,
        description: 'Rendez-vous et interventions',
      },
    ],
  },
  {
    titre: 'Acquisition',
    items: [
      {
        label: 'Marketing',
        path: '/marketing',
        icon: ChartNoAxesCombined,
        description: "Du clic publicitaire à l'intervention",
      },
      {
        label: 'Campagnes',
        path: '/campaigns',
        icon: Megaphone,
        description: 'Campagnes publicitaires',
      },
      {
        label: 'Communications',
        path: '/communications',
        icon: MessagesSquare,
        description: 'SMS, appels et notes',
      },
      {
        label: 'Scénarios',
        path: '/workflows',
        icon: Workflow,
        description: 'Automatisations',
      },
    ],
  },
  {
    titre: 'Gestion',
    items: [
      {
        label: 'Finance',
        path: '/finance',
        icon: WalletCards,
        description: "Chiffre d'affaires, encaissements et marge",
      },
      {
        label: 'Facturation',
        path: '/billing',
        icon: Receipt,
        description: 'Devis, factures et paiements',
      },
      {
        label: 'Fournisseurs',
        path: '/finance/fournisseurs',
        icon: PackageOpen,
        description: 'Achats, factures et avoirs fournisseurs',
      },
      {
        label: 'Rapprochement',
        path: '/finance/rapprochement',
        icon: Link2,
        description: 'Relier achats, factures, clients et marges',
      },
      {
        label: 'Masquer les prix',
        path: '/outils/masquer-prix',
        icon: FileLock2,
        description: 'Copie fournisseur sans prix pour les experts',
      },
      {
        label: 'Réglages',
        path: '/settings',
        icon: Settings,
        description: 'Configuration du CRM',
      },
    ],
  },
];

/** Liste à plat, pour les usages qui ne s'intéressent pas aux sections. */
export const navItems: NavItem[] = navSections.flatMap((s) => s.items);

/**
 * Les quatre écrans de la barre du bas, sur téléphone.
 *
 * Ce sont ceux d'une journée de travail : ce qu'il y a à faire, qui rappeler,
 * quoi traiter, et quand on passe. Le reste — marketing, facturation,
 * réglages — se consulte assis, et reste dans le tiroir.
 *
 * Quatre, plus « Menu ». À cinq entrées sur un écran de 375 px, chaque cible
 * fait encore 75 px de large ; à six, les intitulés se coupent.
 */
export const cheminsPouce: string[] = ['/today', '/relances', '/leads', '/calendar'];

/**
 * Reglages, groupes par nature.
 *
 * Sept entrees a plat ne se lisent pas : on cherche « Assureurs » parmi
 * « Webhooks » et « Meta Ads », qui n'ont rien a voir. Les sections separent
 * ce qui decrit l'atelier, ce qui regle le metier, et ce qui branche
 * l'exterieur.
 */
export const settingsNavSections: NavSection[] = [
  {
    titre: 'Espace de travail',
    items: [
      {
        label: 'Général',
        path: '/settings',
        icon: Settings,
        description: "Coordonnées, horaires, zones d'intervention",
      },
      {
        label: 'Utilisateurs',
        path: '/settings/users',
        icon: Users,
        description: 'Inviter, changer un rôle, retirer un accès',
      },
    ],
  },
  {
    titre: 'Métier',
    items: [
      {
        label: 'Assureurs',
        path: '/settings/insurers',
        icon: Shield,
        description: 'Franchises, conventions et procédures sinistre',
      },
      {
        label: 'Cadences de relance',
        path: '/settings/relances',
        icon: BellRing,
        description: 'Quand un lead revient dans la file, et quand il en sort',
      },
      {
        label: 'Objectifs commerciaux',
        path: '/settings/objectifs-commerciaux',
        icon: Target,
        description: 'Objectifs, résultats et attribution des rendez-vous',
      },
      {
        label: 'Offres commerciales',
        path: '/settings/offres',
        icon: Gift,
        description: 'Paliers encaissés et plafonds par modèle',
      },
      {
        label: 'Couleurs des leads',
        path: '/settings/couleurs-leads',
        icon: Palette,
        description: 'Personnaliser la couleur de chaque étape du pipeline',
      },
      {
        label: 'Documents clients',
        path: '/settings/documents',
        icon: Files,
        description: 'Page client et pièces demandées',
      },
    ],
  },
  {
    titre: 'Connexions',
    items: [
      {
        label: 'Intégrations',
        path: '/settings/integrations',
        icon: Workflow,
        description: 'Connexions externes',
      },
      {
        label: 'Meta Ads',
        path: '/settings/integrations/meta',
        icon: Megaphone,
        description: 'Meta Lead Ads et Conversions API',
      },
      {
        label: 'Google Ads',
        path: '/settings/integrations/google',
        icon: ChartNoAxesCombined,
        description: 'Compte publicitaire, coûts et attribution des clics',
      },
      {
        label: 'PDF fournisseurs',
        path: '/settings/integrations/ai',
        icon: FileSearch,
        description: 'Réglages de l’analyse des documents fournisseurs',
      },
      {
        label: 'Onify',
        path: '/settings/integrations/onify',
        icon: DatabaseZap,
        description: 'Import en lecture seule vers le nouveau CRM',
      },
      {
        label: 'Emails et signature',
        path: '/settings/integrations/email',
        icon: Mail,
        description: 'Boîte IONOS, identité d’envoi et signature',
      },
      {
        label: 'Webhooks',
        path: '/settings/webhooks',
        icon: Webhook,
        description: 'Endpoints entrants',
      },
    ],
  },
];

/** Liste a plat, pour les usages qui ne s'interessent pas aux sections. */
export const settingsNavItems: NavItem[] = settingsNavSections.flatMap((s) => s.items);
