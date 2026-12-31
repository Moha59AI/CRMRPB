import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, ExternalLink, Loader2, MessageSquare, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/lib/supabase';
import {
  fetchLatestClientDocumentRequest, prepareClientDocumentRequest, renewClientDocumentRequestLink,
} from '@/services/client-documents-service';
import { documentSmsMessage, documentSmsPhone, type DocumentSmsTarget } from './onoff-document-message';

type Preview = {
  status: 'ready'; from: string; to: string; message: string; snapshot: string;
};
type Blocked = { status: 'blocked'; error: string };
type Flow = Preview | Blocked | { status: 'checking' | 'disabled' | 'sending' | 'submitted' | 'confirmed' | 'unknown' };

function requestFields(target: DocumentSmsTarget) {
  return {
    lead_id: target.leadId, kind: target.kind, phone: target.phone,
    request_id: target.requestId ?? null, link: target.existingLink?.url ?? null,
  };
}

function readPreview(result: Record<string, unknown> | null, phone: string): Flow {
  if (result?.status === 'disabled') return { status: 'disabled' };
  if (result?.status === 'blocked' && typeof result.error === 'string') {
    return { status: 'blocked', error: result.error };
  }
  if (result?.status === 'ready' && result.to === phone && typeof result.from === 'string'
      && /^\+33[67]\d{8}$/.test(result.from) && typeof result.message === 'string' && result.message.trim()
      && typeof result.snapshot === 'string' && /^[a-f0-9]+$/i.test(result.snapshot)) {
    return { status: 'ready', to: phone, from: result.from, message: result.message, snapshot: result.snapshot };
  }
  return { status: 'blocked', error: 'Impossible de vérifier le SMS et son destinataire. Actualisez le dossier.' };
}

// Un délai dépassé ne prouve pas l’échec de l’envoi. Aucun nouvel essai automatique.
async function invokeOnoff(body: Record<string, unknown>, timeout = 12000) {
  let timer: number | undefined;
  try {
    const response = await Promise.race([
      supabase.functions.invoke<Record<string, unknown>>('onoff-documents', { body }),
      new Promise<null>(resolve => { timer = window.setTimeout(() => resolve(null), timeout); }),
    ]);
    return response && !response.error ? response.data : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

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
    dialog: target && <OnoffDocumentDialog
      key={[target.leadId, target.phone, target.kind, target.requestId, target.existingLink?.expires_at].join(':')}
      target={target} onClose={() => setTarget(null)} />,
  };
}

function OnoffDocumentDialog({ target, onClose }: { target: DocumentSmsTarget; onClose: () => void }) {
  const query = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const { leadId, phone, kind, existingLink } = target;

  const [flow, setFlow] = useState<Flow>({ status: 'checking' });
  const attempt = useRef<string | null>(null);
  const refresh = useCallback(() => {
    for (const key of [['lead', leadId], ['lead-communications', leadId], ['communications'],
      ['relances'], ['relances-compteurs'], ['leads'], ['leads-funnel-summary'], ['client-document-request', leadId]]) {
      void query.invalidateQueries({ queryKey: key });
    }
  }, [leadId, query]);

  useEffect(() => {
    let closed = false;
    void invokeOnoff({ action: 'preview', ...requestFields(target) }).then(data => {
      if (!closed && !attempt.current) setFlow(readPreview(data, target.phone));
    });
    return () => { closed = true; };
  }, [target]);

  const send = async () => {
    if (busy.current || attempt.current || flow.status !== 'ready' || flow.to !== phone) return;
    if (!window.crypto?.randomUUID) {
      setFlow({ status: 'blocked', error: 'Utilisez une connexion sécurisée pour envoyer ce SMS.' });
      return;
    }
    busy.current = true;
    attempt.current = crypto.randomUUID();
    setFlow({ status: 'sending' });
    const data = await invokeOnoff({
      action: 'send', ...requestFields(target), snapshot: flow.snapshot, attempt_id: attempt.current,
    }, 35000);
    busy.current = false;
    void query.invalidateQueries({ queryKey: ['client-document-request', leadId] });
    if (data?.status === 'blocked' && typeof data.error === 'string') {
      setFlow({ status: 'blocked', error: data.error });
      return;
    }
    setFlow({ status: data?.status === 'submitted' ? 'submitted' : 'unknown' });
  };

  useEffect(() => {
    const attemptId = attempt.current;
    if (flow.status !== 'submitted' || !attemptId) return;
    let closed = false;
    let checks = 0;
    let timer: number;
    const check = async () => {
      const result = await invokeOnoff({ action: 'status', attempt_id: attemptId }, 4000);
      if (closed) return;
      if (result?.status === 'confirmed') {
        setFlow({ status: 'confirmed' });
        refresh();
      } else if (++checks < 4) {
        timer = window.setTimeout(check, 2500);
      } else {
        setFlow({ status: 'unknown' });
      }
    };
    timer = window.setTimeout(check, 1500);
    return () => { closed = true; window.clearTimeout(timer); };
  }, [flow.status, refresh]);

  const prepare = async () => {
    if (busy.current || message || attempt.current || flow.status !== 'disabled') return;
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
    if (message || attempt.current) refresh();
    onClose();
  };

  return (
    <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Demande de documents par SMS</DialogTitle>
          <DialogDescription>
            {flow.status === 'disabled' ? 'Envoi automatique non configuré. Validez le SMS dans Onoff Business.'
              : 'Onoff Business · Lien de dépôt privé'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-muted p-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{target.name}</div>
            <span className="select-all text-sm tabular-nums">{phone}</span>
          </div>
          {flow.status === 'disabled' && <Button type="button" size="sm" variant="outline" onClick={() => copy(phone)}>
            <Copy className="mr-1.5 h-4 w-4" />Numéro
          </Button>}
        </div>
        {flow.status === 'checking' && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />Vérification du destinataire et de la ligne…
        </p>}
        {flow.status === 'blocked' && <p className="text-sm text-destructive" role="alert">{flow.error}</p>}
        {flow.status === 'ready' && (
          <>
            <p className="text-sm text-muted-foreground">Ligne d’envoi <strong className="text-foreground tabular-nums">{flow.from}</strong></p>
            <p className="whitespace-pre-line break-words rounded-xl border p-3 text-sm">{flow.message}</p>
            {!existingLink && <p className="text-sm text-muted-foreground">
              Un nouveau lien remplacera l’ancien, s’il existe. Les pièces reçues resteront disponibles.
            </p>}
            <Button type="button" onClick={send}><Send className="mr-2 h-4 w-4" />Envoyer avec Onoff</Button>
          </>
        )}
        {(flow.status === 'sending' || flow.status === 'submitted') && (
          <p role="status" className="flex items-center gap-2 text-sm">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            {flow.status === 'sending' ? 'Transmission de la demande…' : 'En attente de confirmation. Vérifiez dans Onoff avant tout nouvel envoi.'}
          </p>
        )}
        {flow.status === 'confirmed' && <p role="status" className="flex items-center gap-2 text-sm">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />Envoi du SMS confirmé par Onoff.
        </p>}
        {flow.status === 'unknown' && <p role="alert" className="text-sm">
          Envoi non confirmé. Vérifiez la conversation dans Onoff avant de renvoyer le SMS.
        </p>}
        {(flow.status === 'unknown' || flow.status === 'submitted') && (
          <Button variant="outline" asChild>
            <a href="https://phone.onoffbusiness.com/" target="_blank" rel="noopener noreferrer">
              Vérifier dans Onoff<ExternalLink className="ml-2 h-4 w-4" />
            </a>
          </Button>
        )}
        {flow.status !== 'ready' && flow.status !== 'checking' && flow.status !== 'disabled' && (
          <Button type="button" disabled={flow.status === 'sending'} onClick={close}>Fermer</Button>
        )}
        {flow.status === 'disabled' && (message ? (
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
        ))}
      </DialogContent>
    </Dialog>
  );
}
