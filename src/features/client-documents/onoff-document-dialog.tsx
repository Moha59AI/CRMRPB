import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, Loader2, MessageSquare } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/lib/supabase';
import {
  fetchLatestClientDocumentRequest, prepareClientDocumentRequest, renewClientDocumentRequestLink,
} from '@/services/client-documents-service';
import { documentSmsMessage, documentSmsPhone, type DocumentSmsTarget } from './onoff-document-message';

export function useOnoffDocuments() {
  const [target, setTarget] = useState<DocumentSmsTarget | null>(null);
  const open = (params: DocumentSmsTarget) => {
    try {
      setTarget({ ...params, phone: documentSmsPhone(params.phone) });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };
  return {
    open,
    dialog: target && <OnoffDocumentDialog target={target} onClose={() => setTarget(null)} />,
  };
}

function OnoffDocumentDialog({ target, onClose }: { target: DocumentSmsTarget; onClose: () => void }) {
  const query = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const { leadId, phone, kind, existingLink } = target;

  const prepare = async () => {
    if (busy.current || message) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      const { data: lead, error: readError } = await supabase.from('leads')
        .select('id, phone, first_name, contact_id').eq('id', leadId).is('archived_at', null).maybeSingle();
      if (readError || !lead || documentSmsPhone(lead.phone) !== phone) {
        throw new Error('La fiche ou le numéro a changé. Actualisez le dossier.');
      }
      if (lead.contact_id) {
        const { data, error } = await supabase.from('contacts').select('unsubscribed')
          .eq('id', lead.contact_id).maybeSingle();
        if (error || !data) throw new Error('Impossible de vérifier le contact associé.');
        if (data.unsubscribed) throw new Error('Ce contact ne souhaite plus recevoir de messages.');
      }
      const latest = await fetchLatestClientDocumentRequest(leadId);
      if (target.requestId && latest?.id !== target.requestId) {
        throw new Error('La demande documentaire a changé. Actualisez la fiche.');
      }
      if (existingLink && (latest?.id !== existingLink.request_id || latest.status !== 'open'
          || Date.parse(latest.expires_at) !== Date.parse(existingLink.expires_at) || Date.parse(latest.expires_at) <= Date.now())) {
        throw new Error('Ce lien a été remplacé, expiré ou clôturé. Actualisez la fiche.');
      }
      if (kind === 'reminder' && (!latest || latest.status === 'complete' || latest.status === 'revoked')) {
        throw new Error('Cette demande ne peut plus être relancée.');
      }
      const ready = existingLink ?? (kind === 'reminder' && latest
        ? await renewClientDocumentRequestLink(latest.id)
        : await prepareClientDocumentRequest(leadId));
      setMessage(documentSmsMessage(kind, lead.first_name, ready.url,
        latest?.id === ready.request_id ? latest.items : []));
      void query.invalidateQueries({ queryKey: ['client-document-request', leadId] });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(value === phone ? 'Numéro copié' : 'SMS copié. Collez-le dans Onoff.');
    } catch {
      toast.error('Sélectionnez le texte et copiez-le manuellement.');
    }
  };

  const close = () => {
    if (busy.current) return;
    if (message) {
      for (const key of [['lead', leadId], ['lead-communications', leadId], ['communications'],
        ['relances'], ['relances-compteurs'], ['leads'], ['leads-funnel-summary']]) {
        void query.invalidateQueries({ queryKey: key });
      }
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Demande de documents par SMS</DialogTitle>
          <DialogDescription>Vous validerez l’envoi dans Onoff Business.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-muted p-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{target.name}</div>
            <span className="select-all text-sm tabular-nums">{phone}</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => copy(phone)}>
            <Copy className="mr-1.5 h-4 w-4" />Numéro
          </Button>
        </div>
        {message ? (
          <>
            <p className="select-all break-words rounded-xl border p-3 text-sm">{message}</p>
            <p className="text-sm text-muted-foreground">
              Copiez le SMS. Dans Onoff, choisissez ce destinataire, vérifiez la ligne professionnelle et collez le texte avant l’envoi.
              Sur Chrome, vous pouvez aussi survoler le numéro avec l’extension Onoff.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" className="flex-1" onClick={() => copy(message)}>
                <Copy className="mr-2 h-4 w-4" />Copier le SMS
              </Button>
              <Button className="flex-1" variant="outline" asChild>
                <a href="https://phone.onoffbusiness.com/" target="_blank" rel="noopener noreferrer">
                  Ouvrir Onoff<ExternalLink className="ml-2 h-4 w-4" />
                </a>
              </Button>
            </div>
          </>
        ) : (
          <>
            {!existingLink && <p className="text-sm text-muted-foreground">
              La préparation remplace l’ancien lien de dépôt, s’il existe. Les documents déjà reçus restent disponibles.
            </p>}
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            <Button type="button" disabled={pending} onClick={prepare}>
              {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <MessageSquare className="mr-2 h-4 w-4" />}
              Préparer le SMS Onoff
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
