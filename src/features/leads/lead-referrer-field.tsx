import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { fetchLeadReferrer, searchLeadReferrers, type LeadReferrer } from '@/services/lead-referrers-service';

function referrerLabel(person: LeadReferrer) {
  return [person.first_name, person.last_name].filter(Boolean).join(' ').trim() || 'Nom non renseigné';
}

function ReferrerIdentity({ person }: { person: LeadReferrer }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
      <span className="break-words font-medium">{referrerLabel(person)}</span>
      <span className="text-xs text-muted-foreground">{person.vehicle_registration || 'Plaque non renseignée'}</span>
    </span>
  );
}

export function LeadReferrerField({ id, value, onChange, excludeLeadId, disabled }: {
  id: string;
  value: string | null;
  onChange: (value: string | null) => void;
  excludeLeadId?: string;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<LeadReferrer | null>(null);
  const term = query.trim();
  useEffect(() => {
    const timer = setTimeout(() => setSearch(term), 180);
    return () => clearTimeout(timer);
  }, [term]);

  const suggestions = useQuery({
    queryKey: ['lead-referrer-search', search, excludeLeadId],
    queryFn: () => searchLeadReferrers(search, excludeLeadId),
    enabled: !value && !disabled && term === search && search.length >= 2,
    staleTime: 30_000,
    retry: false,
  });
  const selectedRecord = useQuery({
    queryKey: ['lead-referrer', value],
    queryFn: () => fetchLeadReferrer(value!),
    enabled: Boolean(value && selected?.id !== value),
    retry: false,
  });
  const person = selected?.id === value ? selected : selectedRecord.data;

  return (
    <div className="min-w-0 space-y-2 rounded-xl border border-amber-300 bg-amber-50/60 p-3 dark:border-amber-800 dark:bg-amber-950/30">
      <Label htmlFor={value ? undefined : id} className="text-sm font-semibold">Parrain ou marraine</Label>
      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-1.5">
          {person ? <ReferrerIdentity person={person} /> : (
            <span className="text-sm">{selectedRecord.isFetching ? 'Chargement du parrain…' : 'Fiche du parrain indisponible'}</span>
          )}
          <Button type="button" size="icon" variant="ghost" aria-label="Retirer ou modifier le parrain" disabled={disabled}
            onClick={() => { setSelected(null); setQuery(''); setSearch(''); onChange(null); }}>
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id={id} type="search" autoComplete="off" maxLength={100}
              value={query} disabled={disabled} onChange={(event) => setQuery(event.target.value)}
              placeholder="Nom, prénom ou immatriculation" aria-describedby={`${id}-help`}
              className="rounded-lg bg-background pl-9" />
          </div>
          <p id={`${id}-help`} className="text-xs text-muted-foreground">
            Tapez au moins 2 caractères. Le parrain reste facultatif.
          </p>
          {term.length >= 2 && (
            <div aria-live="polite">
              {term !== search || suggestions.isFetching ? (
                <p className="text-xs text-muted-foreground">Recherche en cours…</p>
              ) : suggestions.isError ? (
                <p className="text-xs text-destructive">Recherche indisponible. Réessayez en modifiant la saisie.</p>
              ) : suggestions.data?.length ? (
                <ul aria-label="Parrains correspondants" className="max-h-52 divide-y overflow-y-auto rounded-lg border border-border bg-background">
                  {suggestions.data.map((result) => (
                    <li key={result.id}>
                      <button type="button" className="block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-primary"
                        onClick={() => { setSelected(result); setQuery(''); setSearch(''); onChange(result.id); }}>
                        <ReferrerIdentity person={result} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-xs text-muted-foreground">Aucun client correspondant.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
