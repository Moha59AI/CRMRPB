import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { AcquisitionSource, LeadSource } from '@/types';
import { acquisitionSources, displayAcquisitionSource } from './acquisition-source';
import { sourceLabels } from './lead-shared';

export function SourceBadge({
  source, acquisition, className,
}: { source: LeadSource; acquisition?: AcquisitionSource | null; className?: string }) {
  const channel = displayAcquisitionSource(source, acquisition);
  const option = channel && acquisitionSources[channel];

  return (
    <Badge
      variant="outline"
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none',
        option ? option.color : 'border-border bg-muted/40 text-muted-foreground',
        className,
      )}
    >
      {option && <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', option.dot)} />}
      {option ? option.label : (sourceLabels[source] ?? source)}
    </Badge>
  );
}
