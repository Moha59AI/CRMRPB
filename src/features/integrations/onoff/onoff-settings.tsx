import { useEffect, useRef, useState } from 'react';
import { Copy, ExternalLink, Loader2, PhoneCall, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';

interface Status {
  line: string | null;
  callLines?: { number: string; lastCall: string | null; lastSync: string | null }[];
  webhookUrl: string;
  webhookReady: boolean;
  apiReady: boolean;
  lastSms: string | null;
  lastCall: string | null;
  lastSync: string | null;
}

type Command =
  | { action: 'status' | 'reveal' | 'sync_primary' }
  | { action: 'sync_calls'; number: string }
  | { action: 'save_api'; apiKey: string };

async function invoke(body: Command) {
  const { data, error } = await supabase.functions.invoke<Status & {
    error?: string;
    webhookKey?: string;
    imported?: number;
  }>('onoff-admin', { body });
  if (error || !data || data.error) throw new Error('Onoff');
  return data;
}

async function readStatus(): Promise<Status> {
  const { line, callLines, webhookUrl, webhookReady, apiReady, lastSms, lastCall, lastSync } =
    await invoke({ action: 'status' });
  return { line, callLines, webhookUrl, webhookReady, apiReady, lastSms, lastCall, lastSync };
}

// La clé ne passe jamais dans le DOM, le cache de requêtes ou l’état React.
async function copyWebhookKey() {
  if (!navigator.clipboard) throw new Error('Clipboard');
  const getKey = async () => {
    const { webhookKey } = await invoke({ action: 'reveal' });
    if (!webhookKey) throw new Error('Onoff');
    return webhookKey;
  };
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
    // Safari exige que l’écriture commence pendant le clic.
    const value = getKey().then((key) => new Blob([key], { type: 'text/plain' }));
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': value })]);
  } else {
    await navigator.clipboard.writeText(await getKey());
  }
}

const dateFr = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short',
});

function lastSeen(value: string | null) {
  return value && Number.isFinite(Date.parse(value)) ? dateFr.format(new Date(value)) : 'Aucun';
}

export function OnoffSettings() {
  const { profile, actorProfile, impersonation } = useAuth();
  if (profile?.role !== 'admin' || actorProfile?.role !== 'admin' || profile.dans_zone_test || impersonation) {
    return null;
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="flex items-start gap-4 rounded-xl border border-border bg-card p-5 text-left shadow-sm transition hover:border-primary/30 focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50">
            <PhoneCall className="h-5 w-5" strokeWidth={1.75} />
          </span>
          <span>
            <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              Onoff Business
              <Badge variant="secondary" className="rounded-full text-[10px]">Configurer</Badge>
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Retrouver les appels de l’équipe et les SMS de la ligne principale.
            </span>
          </span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Onoff Business</DialogTitle>
          <DialogDescription>Import des appels et des SMS entrants et sortants.</DialogDescription>
        </DialogHeader>
        <OnoffPanel key={profile.workspace_id} />
      </DialogContent>
    </Dialog>
  );
}

function OnoffPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState('');
  const keyInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    readStatus()
      .then((result) => { if (active) setStatus(result); })
      .catch(() => { if (active) setProblem('Impossible de lire la configuration Onoff.'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  async function run(command: Command) {
    setProblem('');
    setBusy(true);
    try {
      if (command.action === 'reveal') {
        await copyWebhookKey();
        toast.success('Clé du webhook copiée. Collez-la dans Onoff.');
        return;
      }
      if (command.action !== 'status') {
        const result = await invoke(command);
        if (command.action === 'sync_primary' || command.action === 'sync_calls') {
          toast.success(typeof result.imported === 'number'
            ? `Synchronisation terminée · ${result.imported} échanges importés`
            : 'Synchronisation terminée.');
        } else {
          toast.success('Clé API vérifiée et enregistrée.');
        }
      }
    } catch {
      setProblem({
        save_api: 'La clé API n’a pas pu être enregistrée. Vérifiez la clé et votre offre Max.',
        sync_calls: 'Import des appels interrompu. Vérifiez la ligne attribuée dans Onoff et la clé API.',
        sync_primary: 'Synchronisation interrompue. Vérifiez la connexion API puis réessayez.',
        reveal: 'Copie impossible. Autorisez le presse-papiers pour ce site puis réessayez.',
        status: 'Lecture impossible.',
      }[command.action]);
      return;
    } finally {
      if (command.action !== 'reveal') {
        try {
          setStatus(await readStatus());
        } catch {
          setProblem('Impossible de lire la configuration. Actualisez pour vérifier son état.');
        }
      }
      setBusy(false);
    }
  }

  return (
    <div className="min-w-0 space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a className="inline-flex items-center gap-1 text-primary underline" href="https://admin.onoffbusiness.com/" target="_blank" rel="noopener noreferrer">
          Console Onoff <ExternalLink className="h-3.5 w-3.5" />
        </a>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'status' })}>
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Actualiser
        </Button>
      </div>
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
      {status && (
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <dl className="grid gap-3 rounded-lg bg-muted/50 p-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Ligne principale configurée</dt>
              <dd className="font-medium">{status.line || 'Aucune ligne configurée sur le serveur'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">API Onoff</dt>
              <dd className="font-medium">{status.apiReady ? 'Clé vérifiée' : 'Aucune clé vérifiée'}</dd>
            </div>
          </dl>
          {status.callLines?.map(l => (
            <section key={l.number} className="space-y-2 rounded-lg border p-3">
              <h3 className="font-semibold">Appels de l’équipe · {l.number}</h3>
              <p className="text-xs text-muted-foreground">Appels entrants et sortants uniquement. Les SMS de cette ligne restent dans Onoff.</p>
              <dl className="grid gap-2 text-xs sm:grid-cols-2">
                <div><dt className="text-muted-foreground">Dernier appel reçu par webhook</dt><dd>{lastSeen(l.lastCall)}</dd></div>
                <div><dt className="text-muted-foreground">Dernier relevé avec appels</dt><dd>{lastSeen(l.lastSync)}</dd></div>
              </dl>
              <Button type="button" className="w-full" variant="outline" disabled={!status.apiReady}
                onClick={() => run({ action: 'sync_calls', number: l.number })}>
                Synchroniser les appels des dernières 24 h
              </Button>
            </section>
          ))}
          {status.line && (
            <>
              <section className="space-y-2 border-t pt-3">
                <h3 className="font-semibold">1. Webhooks des appels et des SMS</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Dans « Integrations &amp; API », ouvrez « Onoff Call Webhook » puis « Onoff SMS Webhook ».
                  Pour chacun, collez cette URL et la clé du webhook, puis cliquez sur « Integrate ».
                </p>
                {status.webhookUrl && (
                  <div className="flex gap-2">
                    <Input readOnly aria-label="URL du webhook" value={status.webhookUrl} onFocus={(event) => event.target.select()} />
                    <Button type="button" variant="outline" onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(status.webhookUrl);
                        toast.success('URL copiée.');
                      } catch {
                        toast.error('Sélectionnez le champ URL et copiez son contenu.');
                      }
                    }}>Copier l’URL</Button>
                  </div>
                )}
                <Button type="button" variant="outline" disabled={!status.webhookReady} onClick={() => run({ action: 'reveal' })}>
                  <Copy className="mr-2 h-4 w-4" /> Copier la clé du webhook
                </Button>
              </section>
              <form className="space-y-2 border-t pt-3" autoComplete="off" onSubmit={(event) => {
                event.preventDefault();
                const field = keyInput.current;
                if (!field || !field.value.trim() || busy) return;
                const apiKey = field.value.trim();
                field.value = '';
                void run({ action: 'save_api', apiKey });
              }}>
                <label htmlFor="onoff-api" className="font-semibold">2. Clé API Onoff · Max</label>
                <p className="text-xs text-muted-foreground">
                  Générez cette autre clé dans la rubrique « API » de la console Onoff.
                </p>
                <div className="flex gap-2">
                  <Input id="onoff-api" ref={keyInput} type="password" autoComplete="new-password" spellCheck={false}
                    required placeholder={status.apiReady ? 'Clé déjà enregistrée' : 'Coller la clé API'} />
                  <Button type="submit">{status.apiReady ? 'Remplacer' : 'Enregistrer'}</Button>
                </div>
              </form>
              <section className="space-y-3 rounded-lg bg-muted/50 p-3">
                <dl className="grid gap-2 text-xs sm:grid-cols-3">
                  {[
                    ['Dernier webhook d’appel reçu', lastSeen(status.lastCall)],
                    ['Dernier webhook SMS reçu', lastSeen(status.lastSms)],
                    ['Dernier import', lastSeen(status.lastSync)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="font-medium">{value}</dd>
                    </div>
                  ))}
                </dl>
                <Button type="button" disabled={!status.apiReady} className="w-full" onClick={() => run({ action: 'sync_primary' })}>
                  Ligne principale · Synchroniser les dernières 24 h
                </Button>
              </section>
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}
