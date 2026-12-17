import { Link, Navigate, useLocation } from 'react-router-dom';
import { type ReactNode } from 'react';
import { useAuth } from '@/features/auth/auth-context';
import { Button } from '@/components/ui/button';
import { FullPageLoader } from '@/components/FullPageLoader';
import { cheminAutorise, accueilDuRole } from '@/config/permissions';

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, profile, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader />;

  if (!session) return <Navigate to="/login" replace />;

  // Un compte sans profil n'appartient a aucun espace : la RLS lui refuserait
  // tout, autant le dire clairement plutot que d'afficher des ecrans vides.
  if (!profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-8">
        <div className="max-w-md text-center">
          <h1 className="mb-2 text-xl font-semibold text-foreground">
            Accès au CRM indisponible pour ce compte
          </h1>
          <p className="text-sm text-muted-foreground">
            Si vous avez utilisé une autre adresse, reconnectez-vous avec votre compte professionnel.
            Si le problème persiste, contactez votre administrateur.
          </p>
          <Button asChild size="lg" className="mt-6">
            <Link to="/login" replace>Revenir à la connexion</Link>
          </Button>
        </div>
      </div>
    );
  }

  // Le controle cote interface evite d'afficher un ecran qui echouerait de
  // toute facon : la regle qui compte est celle des politiques RLS.
  if (!cheminAutorise(location.pathname, profile.role, profile.dans_zone_test)) {
    return <Navigate to={accueilDuRole(profile.role)} replace />;
  }

  return <>{children}</>;
}
