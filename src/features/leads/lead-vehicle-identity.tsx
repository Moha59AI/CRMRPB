import { Car } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Lead } from '@/types';

/** Identité du véhicule lisible sans ouvrir le détail ni survoler une cellule. */
export function LeadVehicleIdentity({ lead, className, showIcon = false, placeholder = false }: {
  lead: Pick<Lead, 'vehicle_make' | 'vehicle_model' | 'vehicle_registration'>;
  className?: string;
  showIcon?: boolean;
  placeholder?: boolean;
}) {
  const modele = [lead.vehicle_make, lead.vehicle_model].map((v) => v?.trim()).filter(Boolean).join(' ');
  const plaque = lead.vehicle_registration?.trim().toUpperCase();
  if (!modele && !plaque) return placeholder ? <span className="text-muted-foreground">—</span> : null;

  return (
    <span
      data-lead-vehicle-identity
      className={cn('inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 whitespace-normal', className)}
    >
      {modele && (
        <span className="inline-flex min-w-0 max-w-full items-center gap-1">
          {showIcon && <Car className="h-3.5 w-3.5 shrink-0" aria-hidden />}
          <span className="min-w-0 break-words leading-snug">{modele}</span>
        </span>
      )}
      {plaque && (
        <span
          data-lead-registration
          title={`Immatriculation : ${plaque}`}
          className="shrink-0 whitespace-nowrap rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-tight text-foreground"
        >
          {plaque}
        </span>
      )}
    </span>
  );
}
