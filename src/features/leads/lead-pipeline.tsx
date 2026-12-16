import { useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import type { LeadStatus } from '@/types';
import {
  commercialExitStages,
  commercialFunnelStages,
  commercialStageForStatus,
  leadStageDescription,
  type LeadJourneyStage,
} from './lead-shared';

interface LeadPipelineProps {
  statut: LeadStatus;
  onChangerStatut: (statut: LeadStatus) => void;
  desactive?: boolean;
}

/** Le choix manuel est réservé à la fiche, sans changer l'automatisation du tableau. */
export function LeadPipeline({ statut, onChangerStatut, desactive }: LeadPipelineProps) {
  const [confirmation, setConfirmation] = useState<LeadJourneyStage | null>(null);
  const etapeCourante = commercialStageForStatus(statut);
  const parcours = [
    ...commercialFunnelStages,
    ...commercialExitStages.filter((etape) => etape.key === 'intervention'),
    ...commercialExitStages.filter((etape) => etape.key === 'cloture'),
  ];
  const sorties = commercialExitStages.filter((etape) => etape.key === 'perdu' || etape.key === 'sav');
  const indexCourant = parcours.findIndex((etape) => etape.key === etapeCourante.key);

  const demanderChangement = (etape: LeadJourneyStage) => {
    if (desactive || etape.key === etapeCourante.key) return;
    if (etape.terminal) {
      setConfirmation(etape);
      return;
    }
    onChangerStatut(etape.targetStatus);
  };

  const confirmer = () => {
    if (!confirmation || desactive) return;
    onChangerStatut(confirmation.targetStatus);
    setConfirmation(null);
  };

  return (
    <>
      <section aria-label="Étapes du dossier" className="rounded-xl border border-border bg-card px-3 py-2.5">
        <h2 className="mb-2 text-sm font-semibold">Étapes du dossier</h2>
        <div className="flex flex-wrap items-center gap-1.5">
          {[...parcours, ...sorties].map((etape, index) => {
            const active = etape.key === etapeCourante.key;
            const franchie = index < indexCourant;
            return (
              <button
                key={etape.key}
                type="button"
                disabled={desactive || active}
                onClick={() => demanderChangement(etape)}
                title={active ? `${etape.label} — étape actuelle` : `Passer à « ${etape.label} »`}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-semibold transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
                  active
                    ? 'border-primary/50 bg-primary/10 text-foreground'
                    : 'border-border text-muted-foreground enabled:hover:border-primary/40 enabled:hover:bg-muted disabled:opacity-60',
                  !active && etape.key === 'perdu' && 'enabled:hover:border-destructive/40 enabled:hover:text-destructive',
                )}
              >
                {(active || franchie) && (
                  <Check aria-hidden className={cn('h-3.5 w-3.5 shrink-0', active ? 'text-primary' : 'opacity-60')} />
                )}
                {etape.label}
              </button>
            );
          })}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-2">
          <p aria-live="polite" className="min-w-0 flex-1 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Étape actuelle : {etapeCourante.label}</span>
            {' — '}{leadStageDescription(statut)}
          </p>
          {etapeCourante.terminal && (
            <button
              type="button"
              disabled={desactive}
              onClick={() => onChangerStatut('to_call')}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-primary hover:bg-primary/5 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Remettre en nouveau lead
            </button>
          )}
        </div>
      </section>

      <AlertDialog open={confirmation !== null} onOpenChange={(ouvert) => !ouvert && setConfirmation(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmation?.key === 'perdu' ? 'Marquer ce lead comme perdu ?' : confirmation?.key === 'sav' ? 'Passer ce dossier en SAV ?' : 'Clôturer ce dossier ?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmation?.key === 'perdu'
                ? 'Le lead sortira des relances. Vous pourrez le remettre en nouveau lead si le client revient.'
                : confirmation?.key === 'sav'
                  ? 'Le dossier sortira du parcours commercial actif et passera dans le suivi après-vente.'
                  : 'Le dossier sortira du parcours commercial actif. Cette action ne crée pas de facture et ne marque aucun paiement.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Annuler</AlertDialogCancel>
            <AlertDialogAction
              className={cn('rounded-full', confirmation?.key === 'perdu' && 'bg-destructive text-destructive-foreground hover:bg-destructive/90')}
              onClick={confirmer}
            >
              {confirmation?.key === 'perdu' ? 'Marquer perdu' : confirmation?.key === 'sav' ? 'Passer en SAV' : 'Clôturer'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
