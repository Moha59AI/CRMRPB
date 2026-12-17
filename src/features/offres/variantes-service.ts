import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';
import { type ModeleOffre, type VarianteOffre } from './bareme';
import { rolesOffres } from './offres-service';

const COLONNES = 'id,marque,modele,generation,options_vitrage,montant,reference_achat_ht,active';
const PAGE = 200;
export const cleVariantes = (espace: string, modele?: Pick<ModeleOffre, 'marque' | 'modele'> | null) =>
  ['variantes-offres', espace, modele?.marque, modele?.modele] as const;

export function useVariantesOffre(espace: string, modele?: ModeleOffre | null) {
  const { profile } = useAuth();
  return useQuery({
    queryKey: [...cleVariantes(espace, modele), profile?.id, profile?.role],
    enabled: Boolean(modele && profile?.workspace_id === espace && rolesOffres.includes(profile.role)),
    staleTime: 30_000,
    queryFn: async () => {
      const variantes: VarianteOffre[] = [];
      for (let debut = 0; ; debut += PAGE) {
        const { data, error } = await supabase.from('variantes_offres').select(COLONNES)
          .eq('workspace_id', espace).eq('marque', modele!.marque).eq('modele', modele!.modele)
          .order('generation').order('options_vitrage').order('id').range(debut, debut + PAGE - 1);
        if (error || !data) throw new Error('Impossible de charger les variantes.');
        variantes.push(...data);
        if (data.length < PAGE) return variantes;
      }
    },
  });
}

export type SaisieVariante = Pick<VarianteOffre, 'generation' | 'options_vitrage' | 'montant' | 'reference_achat_ht' | 'active'>;
export async function sauverVariante(espace: string, modele: ModeleOffre, saisie: SaisieVariante, id?: string) {
  const table = supabase.from('variantes_offres');
  const requete = id
    ? table.update(saisie).eq('workspace_id', espace).eq('marque', modele.marque).eq('modele', modele.modele).eq('id', id)
    : table.insert({ ...saisie, workspace_id: espace, marque: modele.marque, modele: modele.modele });
  const { data, error } = await requete.select(COLONNES).single();
  if (error?.code === '23505') throw new Error('Cette génération avec ces options existe déjà.');
  if (error || !data) throw new Error('Impossible d’enregistrer la variante. Vérifie ton accès administrateur.');
  return data as VarianteOffre;
}
