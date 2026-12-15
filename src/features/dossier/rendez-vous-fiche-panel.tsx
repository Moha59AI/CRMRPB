import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { CalendarClock, CalendarDays, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { EtatErreur } from '@/components/EtatErreur';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { LIBELLE_STATUT_RDV } from '@/features/calendar/statut-rendez-vous';
import { enregistrerRendezVousAtelier, fetchRendezVousFiche, type RendezVousFiche } from '@/services/planning-service';

export function RendezVousFichePanel({ leadId, onPlanifier, onVoirPlanning }: {
  leadId: string;
  onPlanifier: () => void;
  onVoirPlanning: (rdv: RendezVousFiche) => void;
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
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4" aria-label="Rendez-vous d’intervention">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <CalendarClock className="size-4" aria-hidden /> Rendez-vous
        </h2>
        <Button type="button" size="sm" variant="outline" className="min-h-11 sm:min-h-9" onClick={onPlanifier}>Planifier un RDV</Button>
      </div>
      {rdvs.isPending ? (
        <Skeleton className="h-6 w-full" />
      ) : rdvs.isError ? (
        <EtatErreur titre="Rendez-vous indisponibles" erreur={rdvs.error} onReessayer={() => void rdvs.refetch()} />
      ) : rdvs.data.length === 0 ? (
        <p className="text-xs text-muted-foreground">Aucun rendez-vous planifié sur cette fiche.</p>
      ) : (
        <ul className="space-y-2">
          {rdvs.data.map((rdv) => {
            const idCase = `fiche-rdv-atelier-${rdv.id}`;
            return (
              <li key={rdv.id} className="grid gap-2 rounded-lg border border-border p-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{format(new Date(rdv.start_time), "EEE d MMM 'à' HH:mm", { locale: fr })}</p>
                  <p className="text-xs text-muted-foreground" id={`${idCase}-info`}>
                    {rdv.title} · {LIBELLE_STATUT_RDV[rdv.status]}
                  </p>
                  {(rdv.address || rdv.at_workshop) && (
                    <p className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
                      <MapPin className="mt-0.5 size-3 shrink-0" aria-hidden />
                      {rdv.address || 'Adresse de l’atelier non renseignée'}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="flex min-h-11 items-center gap-2">
                    <Checkbox id={idCase} checked={rdv.at_workshop === true} disabled={enregistrer.isPending}
                      aria-describedby={`${idCase}-info ${idCase}-adresse`}
                      onCheckedChange={(checked) => enregistrer.mutate({ id: rdv.id, atelier: checked === true })} />
                    <Label htmlFor={idCase}>RDV en atelier</Label>
                    <span id={`${idCase}-adresse`} className="sr-only">Cette case ne change pas l’adresse.</span>
                  </div>
                  <Button type="button" size="sm" variant="ghost" className="min-h-11 gap-1.5 px-2 text-primary"
                    onClick={() => onVoirPlanning(rdv)} aria-describedby={`${idCase}-info`}>
                    <CalendarDays className="size-4" aria-hidden /> Voir sur le planning
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
