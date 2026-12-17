import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';
import { baremeValide, lireEncaissement, type BaremeOffres, type ModeleOffre } from './bareme';

const REGLES = 'reste_min_ht,offre_min,seuil_intermediaire_ttc,plafond_intermediaire,seuil_superieur_ttc,plafond_superieur,pas';
const MODELES = 'marque,modele,options_vitrage,reference_encaissee_ttc,reference_achat_ht,plafond,offre_indicative';
export const rolesOffres = ['admin', 'manager', 'advisor'];
export const cleCatalogueOffres = (espace?: string) => ['catalogue-offres', espace] as const;

const TAILLE_PAGE_CATALOGUE = 200;

async function listerModelesOffres(espace: string) {
  const resultats: ModeleOffre[] = [];
  for (let debut = 0; ; debut += TAILLE_PAGE_CATALOGUE) {
    const { data, error } = await supabase.from('modeles_offres').select(MODELES).eq('workspace_id', espace)
      .order('marque').order('modele').range(debut, debut + TAILLE_PAGE_CATALOGUE - 1);
    if (error || !data) throw new Error('Impossible de charger le catalogue complet.');
    resultats.push(...data);
    if (data.length < TAILLE_PAGE_CATALOGUE) return resultats;
  }
}

export function useCatalogueOffres(espace?: string) {
  const { profile } = useAuth();
  const autorise = Boolean(espace && profile?.workspace_id === espace && rolesOffres.includes(profile.role));
  return useQuery({
    queryKey: [...cleCatalogueOffres(espace), profile?.id, profile?.role],
    enabled: autorise,
    staleTime: 30_000,
    queryFn: async () => {
      const [regles, modeles] = await Promise.all([
        supabase.from('baremes_offres').select(REGLES).eq('workspace_id', espace!).maybeSingle(),
        listerModelesOffres(espace!),
      ]);
      if (regles.error) throw new Error('Impossible de charger le barème.');
      const bareme = regles.data as BaremeOffres | null;
      if (bareme && !baremeValide(bareme)) throw new Error('Le barème est incohérent.');
      return { bareme, modeles };
    },
  });
}

export function useEncaissementOffre(espace: string, leadId: string, active: boolean) {
  const { profile } = useAuth();
  return useQuery({
    queryKey: ['offres-encaissement-dossier', espace, leadId, profile?.id, profile?.role],
    enabled: Boolean(active && leadId && profile?.workspace_id === espace && rolesOffres.includes(profile.role)),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('encaissement_offre_dossier', { p_lead_id: leadId }).single();
      if (error) throw new Error('Encaissement indisponible.');
      return lireEncaissement(data);
    },
  });
}

export async function sauverBareme(espace: string, bareme: BaremeOffres) {
  const { error } = await supabase.from('baremes_offres').upsert({ workspace_id: espace, ...bareme });
  if (error) throw new Error('Impossible d’enregistrer le barème. Vérifie ton accès administrateur.');
}

export async function sauverModeleOffre(espace: string, modele: ModeleOffre) {
  const { data, error } = await supabase.from('modeles_offres').update({
    options_vitrage: modele.options_vitrage, reference_encaissee_ttc: modele.reference_encaissee_ttc,
    reference_achat_ht: modele.reference_achat_ht, plafond: modele.plafond,
  }).eq('workspace_id', espace).eq('marque', modele.marque).eq('modele', modele.modele)
    .select(MODELES).single();
  if (error || !data) throw new Error('Impossible d’enregistrer le véhicule. Vérifie ton accès administrateur.');
  return data as ModeleOffre;
}

export async function modifierOffreIndicative(espace: string, modele: ModeleOffre, montant: number | null) {
  const { data, error } = await supabase.from('modeles_offres').update({ offre_indicative: montant })
    .eq('workspace_id', espace).eq('marque', modele.marque).eq('modele', modele.modele)
    .select(MODELES).single();
  if (error || !data) throw new Error('Impossible d’enregistrer le montant. Vérifie ton accès administrateur puis réessaie.');
  return data as ModeleOffre;
}

export async function ajouterModeleOffre(espace: string, modele: ModeleOffre): Promise<ModeleOffre> {
  const { data, error } = await supabase.from('modeles_offres').insert({ workspace_id: espace, ...modele })
    .select(MODELES).single();
  if (error?.code === '23505') throw new Error('Ce véhicule existe déjà. Sélectionne sa ligne sans la remplacer.');
  if (error || !data) throw new Error('Le véhicule n’a pas été ajouté. Vérifie ton accès administrateur puis réessaie.');
  return data as ModeleOffre;
}
