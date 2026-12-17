import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { CalendarClock } from 'lucide-react';
import { toast } from 'sonner';
import { EtatErreur } from '@/components/EtatErreur';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { LIBELLE_STATUT_RDV } from '@/features/calendar/statut-rendez-vous';
import { enregistrerRendezVousAtelier, fetchRendezVousFiche, type RendezVousFiche } from '@/services/planning-service';

export function RendezVousFichePanel({ leadId, onVoirRendezVous }: {
  leadId: string;
  onVoirRendezVous?: () => void;
}) {
  const client = useQueryClient();
  const cle = ['rendez-vous-fiche', leadId];
  const rdvs = useQuery({ queryKey: cle, queryFn: () => fetchRendezVousFiche(leadId) });
  const enregistrer = useMutation({
    mutationFn: ({ id, atelier }: { id: string; atelier: boolean }) => enregistrerRendezVousAtelier(id, atelier),
    onSuccess: (atelier, { id }) => {
      client.setQueryData<RendezVousFiche[]>(cle, (liste) =>
        liste?.map((rdv) => rdv.id === id ? { ...rdv, at_workshop: atelier } : rdv));
      void client.invalidateQueries({ queryKey: cle });
      void client.invalidateQueries({ queryKey: ['appointments'] });
      toast.success(atelier ? 'Rendez-vous indiqué en atelier' : 'Mention atelier retirée');
    },
    onError: (e: Error) => {
      toast.error('Le lieu du rendez-vous n’a pas été modifié', { description: e.message });
      void client.invalidateQueries({ queryKey: cle });
    },
  });
  const rdvSuivant = rdvs.data?.find((rdv) => Date.parse(rdv.start_time) >= Date.now());
  const caseAtelier = (rdv: RendezVousFiche, id: string, decritPar: string) => (
    <div className="flex min-h-9 items-center gap-2">
      <Checkbox id={id} checked={rdv.at_workshop === true} disabled={enregistrer.isPending}
        aria-describedby={decritPar}
        onCheckedChange={(checked) => enregistrer.mutate({ id: rdv.id, atelier: checked === true })} />
      <Label htmlFor={id} className="cursor-pointer py-2">RDV en atelier</Label>
    </div>
  );
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4" aria-label="Rendez-vous d’intervention">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <CalendarClock className="size-4 text-primary" aria-hidden /> {onVoirRendezVous ? 'Prochain rendez-vous' : 'Rendez-vous Onify'}
        </h2>
        {!onVoirRendezVous && <Button asChild size="sm" variant="outline">
          <a href="https://app.onify.fr/glass" target="_blank" rel="noopener noreferrer">Ouvrir Onify</a>
        </Button>}
      </div>
      {!onVoirRendezVous && <p className="text-xs text-muted-foreground">
        La prise et la modification des créneaux se font dans Onify. La mention atelier est réglable ici.
      </p>}
      {rdvs.isPending ? (
        <Skeleton className="h-6 w-full" />
      ) : rdvs.isError ? (
        <EtatErreur titre="Rendez-vous indisponibles" erreur={rdvs.error} onReessayer={() => void rdvs.refetch()} />
      ) : onVoirRendezVous ? (
        <div className="space-y-2">
          {rdvSuivant ? <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <p id={`fiche-prochain-rdv-${rdvSuivant.id}-date`} className="text-sm font-semibold">
                {format(new Date(rdvSuivant.start_time), "EEEE d MMMM 'à' HH:mm", { locale: fr })}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {LIBELLE_STATUT_RDV[rdvSuivant.status]}{rdvSuivant.at_workshop
                  ? <span className="ml-1.5 rounded-full bg-violet-100 px-2 py-0.5 font-medium text-violet-900">Atelier</span> : null}
              </p>
              {typeof rdvSuivant.glass_ordered === 'boolean' &&
                <p className="mt-1 text-xs text-muted-foreground">
                  {rdvSuivant.glass_ordered ? 'Pare-brise commandé' : 'Pare-brise non marqué comme commandé'}
                </p>}
            </div>
            {caseAtelier(rdvSuivant, `fiche-prochain-rdv-${rdvSuivant.id}-atelier`, `fiche-prochain-rdv-${rdvSuivant.id}-date`)}
          </div> : <p className="text-xs text-muted-foreground">Pas de prochain rendez-vous dans le planning.</p>}
          <Button type="button" size="sm" variant="outline" onClick={onVoirRendezVous}>Voir les rendez-vous</Button>
        </div>
      ) : rdvs.data.length === 0 ? (
        <p className="text-xs text-muted-foreground">Aucun rendez-vous planifié sur cette fiche.</p>
      ) : (
        <ul className="space-y-2">
          {rdvs.data.map((rdv) => {
            const idCase = `fiche-rdv-atelier-${rdv.id}`;
            return (
              <li key={rdv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{format(new Date(rdv.start_time), "EEE d MMM 'à' HH:mm", { locale: fr })}</p>
                  <p className="truncate text-xs text-muted-foreground" id={`${idCase}-info`}>
                    {rdv.title} · {LIBELLE_STATUT_RDV[rdv.status]}
                  </p>
                </div>
                {caseAtelier(rdv, idCase, `${idCase}-info`)}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
