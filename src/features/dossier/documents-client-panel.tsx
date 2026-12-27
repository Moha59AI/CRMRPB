import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2, Clock3, Copy, FileText, Loader2, MessageSquare,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { ClientDocumentActivityTimeline } from '@/features/client-documents/client-document-activity-timeline';
import { documentReminderMessage } from '@/features/client-documents/document-reminder-message';
import { StaffDocumentPreview } from '@/features/client-documents/staff-document-preview';
import { cn } from '@/lib/utils';
import {
  clientDocumentFiles, createClientDocumentRequest, fetchClientDocumentRequests,
  renewClientDocumentRequestLink,
} from '@/services/client-documents-service';
import { journaliserPreparationContact } from '@/services/activity-service';
import type { Lead } from '@/types';
import { ClaimDeclarationStaffPanel } from '@/features/claim-declarations/claim-declarations';
import { StaffDocumentIndexer } from './staff-document-indexer';

export function DocumentsClientPanel({ lead }: { lead: Lead }) {
  const queryClient = useQueryClient();
  const [latestUrl, setLatestUrl] = useState<string | null>(null);

  const requests = useQuery({
    queryKey: ['client-document-request', lead.id],
    queryFn: () => fetchClientDocumentRequests(lead.id),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const current = requests.data?.[0] ?? null;

  const create = useMutation({
    mutationFn: () => createClientDocumentRequest(lead.id),
    onSuccess: (created) => {
      setLatestUrl(created.url);
      queryClient.invalidateQueries({ queryKey: ['client-document-request', lead.id] });
      toast.success('Nouveau lien documentaire créé');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const remind = useMutation({
    mutationFn: async () => {
      if (!current) throw new Error('Aucune demande documentaire à relancer.');
      if (!lead.phone) throw new Error('Le numéro de téléphone du client est manquant.');

      const renewed = await renewClientDocumentRequestLink(current.id);
      const message = documentReminderMessage(lead, renewed.url, current.items);
      let journalError: string | null = null;
      try {
        await journaliserPreparationContact({ leadId: lead.id, type: 'sms_outbound', contenu: message });
      } catch (error) {
        journalError = (error as Error).message;
      }
      return { ...renewed, message, journalError };
    },
    onSuccess: (renewed) => {
      setLatestUrl(renewed.url);
      queryClient.invalidateQueries({ queryKey: ['client-document-request', lead.id] });
      queryClient.invalidateQueries({ queryKey: ['lead-communications', lead.id] });
      queryClient.invalidateQueries({ queryKey: ['relances'] });
      queryClient.invalidateQueries({ queryKey: ['relances-compteurs'] });
      queryClient.invalidateQueries({ queryKey: ['communications'] });
      if (renewed.journalError) {
        toast.warning('Le SMS est prêt, mais la relance n’a pas pu être ajoutée à l’historique.');
      } else {
        toast.success('SMS déclaré envoyé. Vérifiez l’envoi dans votre messagerie.');
      }
      window.location.href = `sms:${lead.phone}?body=${encodeURIComponent(renewed.message)}`;
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const copy = async (url: string) => {
    await navigator.clipboard.writeText(url);
    toast.success('Lien copié');
  };

  const composeSms = (url: string) => {
    if (!lead.phone) return;
    const firstName = lead.first_name?.trim();
    const message = `Bonjour${firstName ? ` ${firstName}` : ''}, vous pouvez déposer vos documents pour votre dossier pare-brise ici : ${url} — Relais Pare-Brise`;
    window.location.href = `sms:${lead.phone}?body=${encodeURIComponent(message)}`;
    void journaliserPreparationContact({ leadId: lead.id, type: 'sms_outbound', contenu: message })
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['lead-communications', lead.id] });
        queryClient.invalidateQueries({ queryKey: ['communications'] });
        queryClient.invalidateQueries({ queryKey: ['relances'] });
        queryClient.invalidateQueries({ queryKey: ['relances-compteurs'] });
      })
      .catch((error: Error) => toast.warning(error.message));
  };

  if (requests.isLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  }

  if (requests.isError) {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-10 text-center">
        <p className="text-sm font-medium text-destructive">Impossible de charger les documents.</p>
        <Button variant="outline" className="mt-3 rounded-full" onClick={() => requests.refetch()}>
          Réessayer
        </Button>
      </div>
    );
  }

  const previousReceived = (requests.data ?? []).slice(1).flatMap((previousRequest) => (
    previousRequest.items.flatMap((item) => (
      clientDocumentFiles(item).map((file) => ({
        item,
        file,
        requestCreatedAt: previousRequest.created_at,
      }))
    ))
  ));
  const received = current?.items.filter((item) => ['uploaded', 'validated'].includes(item.status)).length ?? 0;
  const receivedFiles = current?.items.reduce((count, item) => count + clientDocumentFiles(item).length, 0) ?? 0;
  const requiredItems = current?.items.filter((item) => item.required) ?? [];
  const receivedRequired = requiredItems.filter((item) => ['uploaded', 'validated'].includes(item.status)).length;
  const progress = requiredItems.length ? Math.round((receivedRequired / requiredItems.length) * 100) : 100;
  const missingRequired = current?.items.filter(
    (item) => item.required && !['uploaded', 'validated'].includes(item.status),
  ) ?? [];
  const canRemind = Boolean(current && current.status !== 'complete' && missingRequired.length > 0);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <ClaimDeclarationStaffPanel key={lead.id} leadId={lead.id} />
      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-base font-semibold">Collecte des documents</h3>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Le client ouvre un lien privé et dépose lui-même ses photos ou PDF. Le lien expire après 30 jours.
            </p>
          </div>
          <Button className="shrink-0 rounded-full" disabled={create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : current ? <RefreshCw className="mr-2 h-4 w-4" /> : <FileText className="mr-2 h-4 w-4" />}
            {current ? 'Nouveau lien' : 'Créer le lien'}
          </Button>
        </div>

        {latestUrl && (
          <div className="mt-4 rounded-xl border border-done/25 bg-done-soft p-3">
            <p className="text-xs font-medium text-done">Lien prêt à envoyer</p>
            <p className="mt-1 truncate text-xs text-muted-foreground">{latestUrl}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" className="rounded-full" onClick={() => copy(latestUrl)}>
                <Copy className="mr-1.5 h-3.5 w-3.5" />Copier
              </Button>
              <Button size="sm" className="rounded-full" disabled={!lead.phone} onClick={() => composeSms(latestUrl)}>
                <MessageSquare className="mr-1.5 h-3.5 w-3.5" />Envoyer par SMS
              </Button>
            </div>
          </div>
        )}
      </section>

      <StaffDocumentIndexer lead={lead} requests={requests.data ?? []} />

      {current ? (
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Dernière demande</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {current.status === 'complete'
                  ? `Toutes les pièces obligatoires sont arrivées · ${receivedFiles} fichier${receivedFiles > 1 ? 's' : ''}`
                  : `${received} catégorie${received > 1 ? 's' : ''} reçue${received > 1 ? 's' : ''} · ${receivedFiles} fichier${receivedFiles > 1 ? 's' : ''}`}
              </p>
            </div>
            <span className={cn(
              'rounded-full px-2.5 py-1 text-xs font-medium',
              current.status === 'complete' ? 'bg-done-soft text-done' :
                current.status === 'open' ? 'bg-due-soft text-due' : 'bg-muted text-muted-foreground',
            )}>
              {current.status === 'complete' ? 'Complet' : current.status === 'open' ? 'En attente' : current.status === 'expired' ? 'Expiré' : 'Remplacé'}
            </span>
          </div>
          <Progress value={progress} className="mt-4" />

          {canRemind && (
            <div className="mt-4 flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary/5 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium">{missingRequired.length} pièce{missingRequired.length > 1 ? 's' : ''} obligatoire{missingRequired.length > 1 ? 's' : ''} encore attendue{missingRequired.length > 1 ? 's' : ''}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Le bouton renouvelle le lien sécurisé sans perdre les documents déjà reçus.
                </p>
              </div>
              <Button
                size="sm"
                className="w-full shrink-0 rounded-full sm:w-auto"
                disabled={!lead.phone || remind.isPending}
                onClick={() => remind.mutate()}
              >
                {remind.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <MessageSquare className="mr-1.5 h-3.5 w-3.5" />}
                Relancer par SMS
              </Button>
            </div>
          )}

          <div className="mt-4 divide-y divide-border">
            {current.items.map((item) => {
              const uploaded = ['uploaded', 'validated'].includes(item.status);
              const files = clientDocumentFiles(item);
              return (
                <div key={item.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-3">
                    {uploaded ? <CheckCircle2 className="h-4 w-4 shrink-0 text-done" /> : <Clock3 className="h-4 w-4 shrink-0 text-muted-foreground" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{item.label}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {files.length > 0
                          ? `${files.length} fichier${files.length > 1 ? 's' : ''} reçu${files.length > 1 ? 's' : ''}`
                          : item.required ? 'En attente — obligatoire' : 'En attente — facultatif'}
                      </p>
                    </div>
                  </div>
                  {files.length > 0 && (
                    <div className="mt-3 space-y-3 sm:ml-7">
                      {files.map((file) => (
                        file.storage_path ? (
                          <StaffDocumentPreview
                            key={file.id}
                            storagePath={file.storage_path}
                            originalName={file.original_name}
                            mimeType={file.mime_type}
                          />
                        ) : (
                          <div key={file.id} className="flex min-w-0 items-center gap-2 rounded-lg bg-muted/40 px-3 py-3">
                            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{file.original_name}</span>
                            <span className="text-[11px] text-muted-foreground">Aperçu indisponible</span>
                          </div>
                        )
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <ClientDocumentActivityTimeline
            activity={current.activity}
            lastOpenedAt={current.last_opened_at}
            items={current.items}
            className="mt-4 border-t border-border pt-4"
          />
        </section>
      ) : (
        <div className="rounded-xl border border-dashed border-border py-14 text-center">
          <FileText className="mx-auto h-7 w-7 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">Aucune demande envoyée</p>
          <p className="mt-1 text-xs text-muted-foreground">Créez le premier lien sécurisé pour ce client.</p>
        </div>
      )}

      {previousReceived.length > 0 && (
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <div>
            <h3 className="text-sm font-semibold">Documents déjà reçus</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Ces pièces restent disponibles même lorsqu’un nouveau lien a été créé.
            </p>
          </div>
          <div className="mt-4 divide-y divide-border">
            {previousReceived.map(({ item, file, requestCreatedAt }) => (
              <div key={file.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-done" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.label}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      Reçu avec la demande du {new Date(requestCreatedAt).toLocaleDateString('fr-FR')}
                    </p>
                  </div>
                </div>
                <div className="mt-3 sm:ml-7">
                  {file.storage_path ? (
                    <StaffDocumentPreview
                      storagePath={file.storage_path}
                      originalName={file.original_name}
                      mimeType={file.mime_type}
                    />
                  ) : (
                    <div className="rounded-lg bg-muted/40 px-3 py-3 text-xs text-muted-foreground">
                      {file.original_name} · aperçu indisponible
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
