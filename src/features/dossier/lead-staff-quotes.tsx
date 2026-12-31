import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Loader2, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/auth-context';
import { StaffDocumentPreview } from '@/features/client-documents/staff-document-preview';
import { fetchLeadStaffQuotes, uploadLeadStaffQuote, LEAD_STAFF_QUOTES_BUCKET } from '@/services/lead-staff-quotes-service';
import type { Lead } from '@/types';

export function LeadStaffQuotes({ lead }: { lead: Lead }) {
  const { profile, actorProfile } = useAuth();
  const allowed = Boolean(profile && actorProfile && profile.workspace_id === lead.workspace_id
    && actorProfile.workspace_id === lead.workspace_id
    && ['admin', 'manager', 'advisor'].includes(profile.role)
    && ['admin', 'manager', 'advisor'].includes(actorProfile.role));
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const queryKey = ['lead-staff-quotes', lead.id];
  const quotes = useQuery({
    queryKey, queryFn: () => fetchLeadStaffQuotes(lead.id), enabled: allowed,
  });
  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Sélectionnez un devis PDF.');
      await uploadLeadStaffQuote(lead, file);
    },
    onSuccess: async () => {
      setFile(null);
      if (inputRef.current) inputRef.current.value = '';
      await queryClient.invalidateQueries({ queryKey });
      toast.success('Devis indexé dans la fiche');
    },
    onError: (error: Error) => toast.error(error.message),
  });
  if (!allowed) return null;
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><FileText className="h-4 w-4 text-primary" />Devis</h3>
      <p className="mt-1 text-xs text-muted-foreground">Documents internes à l’équipe, non transmis au client.</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input ref={inputRef} type="file" accept="application/pdf,.pdf" aria-label="Sélectionner un devis PDF"
          disabled={upload.isPending}
          className="min-w-0 flex-1 rounded-md border border-input bg-card p-2 text-sm"
          onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)} />
        <Button type="button" className="rounded-full" disabled={!file || upload.isPending} onClick={() => upload.mutate()}>
          {upload.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UploadCloud className="mr-2 h-4 w-4" />}
          Ajouter le devis
        </Button>
      </div>
      {quotes.isLoading && <p className="mt-3 text-xs text-muted-foreground">Chargement des devis…</p>}
      {quotes.isError && <p className="mt-3 text-xs text-destructive">Impossible de charger les devis. <button onClick={() => quotes.refetch()} className="underline">Réessayer</button></p>}
      {quotes.data?.length === 0 && <p className="mt-3 text-xs text-muted-foreground">Aucun devis indexé.</p>}
      <div className="mt-3 space-y-3">
        {quotes.data?.map((q) => <StaffDocumentPreview key={q.id} storagePath={q.storage_path}
          originalName={q.original_name} mimeType="application/pdf" bucket={LEAD_STAFF_QUOTES_BUCKET} />)}
      </div>
    </section>
  );
}
