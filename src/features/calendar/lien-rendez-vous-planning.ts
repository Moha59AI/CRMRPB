import { format } from 'date-fns';
import type { Appointment } from '@/types';

/** Même jour local que celui affiché dans le planning, même près de minuit. */
export function lienRendezVousPlanning(rdv: Pick<Appointment, 'id' | 'start_time'>): string {
  const jour = format(new Date(rdv.start_time), 'yyyy-MM-dd');
  return `/calendar?${new URLSearchParams({ rdv: rdv.id, jour })}`;
}
