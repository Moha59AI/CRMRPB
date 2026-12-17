import { NavLink, Outlet, useMatch } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { settingsNavSections } from '@/config/navigation';
import { cheminAutorise } from '@/config/permissions';
import { useAuth } from '@/features/auth/auth-context';
import { useCatalogueOffres } from '@/features/offres/offres-service';

/**
 * Navigation des réglages, groupée par nature.
 *
 * Sept entrées à plat ne se lisent pas : on cherchait « Assureurs » entre
 * « Webhooks » et « Meta Ads », qui n'ont rien à voir. Les sections séparent
 * ce qui décrit l'atelier, ce qui règle le métier, et ce qui branche
 * l'extérieur.
 *
 * Une colonne plutôt qu'une barre d'onglets : des intitulés de section n'ont
 * pas de place sur une seule ligne, et c'est justement eux qui rendent la
 * liste lisible.
 *
 * Les entrées sont filtrées par rôle. Proposer un lien qui mène à une
 * redirection est pire que ne pas le proposer : l'utilisateur croit à une
 * panne.
 */
export function SettingsLayout() {
  const { profile } = useAuth();
  const pageOffres = Boolean(useMatch('/settings/offres'));
  const catalogueOffres = useCatalogueOffres(profile?.role === 'admin' && !profile.dans_zone_test ? profile.workspace_id : undefined);

  const sections = settingsNavSections
    .map((s) => ({
      ...s,
      items: s.items.filter((i) => cheminAutorise(i.path, profile?.role ?? null)
        && (i.path !== '/settings/offres' || profile?.dans_zone_test || Boolean(catalogueOffres.data?.bareme))),
    }))
    .filter((s) => s.items.length > 0);

  return (
    <div className={cn(
      'flex flex-col md:flex-row',
      // La coque du CRM coupe le débordement : le catalogue long a besoin d'une zone verticale bornée.
      pageOffres ? 'min-h-0 flex-1 overflow-y-auto md:overflow-hidden' : 'min-h-full',
    )}>
      <nav
        aria-label="Réglages"
        className={cn(
          'crm-settings-nav shrink-0 border-b border-border bg-card/75 md:w-60 md:border-b-0 md:border-r',
          'px-3 py-3 md:py-4',
          pageOffres && 'md:overflow-y-auto',
        )}
      >
        {sections.map((section) => (
          <div key={section.titre} className="mb-4 last:mb-0">
            <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {section.titre}
            </p>

            {/* Defilement horizontal sur petit ecran : une colonne de sept
                liens y prendrait tout l'espace avant le contenu. */}
            <div className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
              {section.items.map((item) => {
                const Icone = item.icon;
                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    // `end` sur /settings seulement : sinon l'entree Général
                    // resterait active sur toutes les sous-pages.
                    end={item.path === '/settings'}
                    title={item.description}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3 py-2',
                        'text-sm transition-all',
                        isActive
                          ? 'bg-primary/10 font-semibold text-primary shadow-sm ring-1 ring-primary/10'
                          : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                      )
                    }
                  >
                    <Icone className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className={cn(
        'flex min-h-0 min-w-0 flex-col',
        pageOffres ? 'shrink-0 md:flex-1 md:overflow-y-auto' : 'flex-1',
      )}>
        <Outlet />
      </div>
    </div>
  );
}
