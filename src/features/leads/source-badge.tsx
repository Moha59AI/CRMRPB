import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { AcquisitionSource, LeadSource } from '@/types';
import { acquisitionSources, displayAcquisitionSource } from './acquisition-source';
import { sourceLabels } from './lead-shared';
import { sitePageLabels, type SitePage } from './site-attribution';

export function SourceBadge({
  source, acquisition, page, className,
}: { source: LeadSource; acquisition?: AcquisitionSource | null; page?: SitePage | null; className?: string }) {
  const channel = displayAcquisitionSource(source, acquisition);
  const option = channel && acquisitionSources[channel];

  const badge = (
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
  if (!page) return badge;
  return (
    <span className="inline-flex shrink-0 flex-col items-start gap-0.5 align-middle">
      {badge}
      <span className={cn(
        'whitespace-nowrap pl-1 text-[11px] font-semibold leading-tight',
        page === 'lp' && 'text-blue-800 dark:text-blue-200',
        page === 'classic' && 'text-cyan-900 dark:text-cyan-200',
        page === 'unknown' && 'font-normal text-muted-foreground',
      )}>
        {sitePageLabels[page]}
      </span>
    </span>
  );
}
