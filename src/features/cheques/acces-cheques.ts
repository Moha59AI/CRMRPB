import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';

export const CHEQUES_URL = '/functions/crm-cheques/index.html';

export type PermissionCheque = 'capture' | 'finance';

interface IdentiteCheque {
  userId: string;
  workspaceId: string;
}

/** Never infer cheque rights from the CRM role or the user's name. */
export function validerAccesCheque(data: unknown, identite: IdentiteCheque): PermissionCheque | null {
  if (!data || typeof data !== 'object') return null;
  const acces = data as Record<string, unknown>;
  return acces.actor_id === identite.userId && acces.workspace_id === identite.workspaceId
    && (acces.permission === 'capture' || acces.permission === 'finance')
    ? acces.permission : null;
}

export function useAccesCheques(): PermissionCheque | null {
  const { user, actorProfile, profile, impersonation, loading } = useAuth();
  const autorise = !loading && !!user && !!actorProfile && !!profile
    && !impersonation && user.id === actorProfile.id && user.id === profile.id
    && actorProfile.workspace_id === profile.workspace_id
    && !actorProfile.dans_zone_test && !profile.dans_zone_test;
  const userId = user?.id ?? '';
  const workspaceId = actorProfile?.workspace_id ?? '';
  const query = useQuery({
    queryKey: ['cheque-access', userId, workspaceId],
    enabled: autorise,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('cheque_access');
      if (error) return null;
      return validerAccesCheque(data, { userId, workspaceId });
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  // An old query result must not persist across a test/impersonation switch.
  return autorise && query.isSuccess && !query.isError && !query.isFetching ? query.data : null;
}
