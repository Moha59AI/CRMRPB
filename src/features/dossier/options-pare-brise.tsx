import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import type { Lead } from '@/types';

const options = [
  ['has_adas_camera', 'Caméra ADAS'],
  ['has_rain_sensor', 'Capteur de pluie'],
] as const;

export function OptionsPareBrise({ lead, onUpdate, disabled }: {
  lead: Pick<Lead, 'id' | 'has_adas_camera' | 'has_rain_sensor'>;
  onUpdate: (updates: Partial<Lead>) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="mt-3 min-w-0 rounded-lg border border-border p-3" disabled={disabled}>
      <legend className="px-1 text-xs font-semibold text-foreground">Options du pare-brise</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map(([key, label]) => {
          const value = lead[key] ?? null;
          const id = `pare-brise-${lead.id}-${key}`;
          return (
            <div key={key} className="min-w-0 rounded-md bg-muted/50 px-3 py-1">
              <div className="flex min-h-11 items-center gap-2.5">
                <Checkbox id={id} type="button" disabled={disabled}
                  checked={value ?? 'indeterminate'} aria-describedby={`${id}-etat`}
                  className="relative size-5 data-[state=indeterminate]:[&_svg]:invisible data-[state=indeterminate]:after:absolute data-[state=indeterminate]:after:inset-x-1 data-[state=indeterminate]:after:top-1/2 data-[state=indeterminate]:after:h-px data-[state=indeterminate]:after:-translate-y-1/2 data-[state=indeterminate]:after:bg-primary"
                  onCheckedChange={(checked) => onUpdate({ [key]: checked === true })} />
                <Label htmlFor={id} className="cursor-pointer py-2 leading-snug">{label}</Label>
              </div>
              <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-2">
                <span id={`${id}-etat`} className="text-xs text-muted-foreground" aria-live="polite">
                  {value === null ? 'À vérifier' : value ? 'Présent' : 'Absent'}
                </span>
                {!disabled && (
                  <button type="button" className="min-h-10 text-left text-xs font-medium text-primary underline-offset-2 hover:underline"
                    aria-label={value === null ? `Confirmer l’absence : ${label}` : `Remettre à vérifier : ${label}`}
                    onClick={() => onUpdate({ [key]: value === null ? false : null })}>
                    {value === null ? 'Marquer absent' : 'Remettre à vérifier'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
