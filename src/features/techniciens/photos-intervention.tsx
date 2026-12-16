import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

import { listPilotPhotos } from './photos-intervention-service';

export function PhotosInterventionFiche({ dossierId }: { dossierId: string }) {
  const [message,setMessage] = useState('');
  const photos = useQuery({
    queryKey: ['photos-intervention-pilote-fiche', dossierId],
    queryFn: async () => {
      const { data, error } = await supabase.from('appointments').select('id').eq('lead_id',dossierId).eq('type','intervention');
      if (error) throw error;
      return listPilotPhotos(data.map((row) => row.id));
    },
    refetchInterval: 10000,
  });
  async function ouvrir(path: string) {
    setMessage('');
    const { data, error } = await supabase.storage.from('intervention-photos').download(path);
    if (error || !data) { setMessage('Photo indisponible. Réessaie dans un instant.'); return; }
    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url; link.download = 'photo-intervention.jpg'; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return <section className="rounded-xl border bg-card p-4">
    <h3 className="mb-2 font-semibold">Photos avant / après la pose</h3>
    {photos.isPending && <p className="text-sm">Chargement…</p>}
    {photos.isError && <p role="alert" className="text-sm">Impossible de charger les photos.</p>}
    {photos.data?.length === 0 && <p className="text-sm text-muted-foreground">Pas encore de photo d’intervention.</p>}
    <div className="grid gap-3 sm:grid-cols-2">{(['avant','apres'] as const).map(kind => {
      const items = photos.data?.filter(photo => photo.kind === kind) ?? [];
      if (!items.length) return null;
      return <div key={kind}><h4 className="text-sm font-medium">{kind === 'avant' ? 'Avant' : 'Après'}</h4>
        {items.map((photo,index) => <button key={photo.id} type="button" className="block min-h-11 text-sm underline"
          onClick={() => void ouvrir(photo.storage_path)}>Télécharger la photo {index+1}</button>)}</div>;
    })}</div>
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
