import { useEffect, useRef, useState } from 'react';
import { Headphones, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/auth-context';
import { formatDateTime } from '@/features/leads/lead-shared';
import { supabaseUrl } from '@/lib/supabase';
import type { Communication } from '@/types';
import { loadOnoffRecording, recordingStatus, type RecordingError } from './onoff-audio';

export function OnoffRecording({ communication: c }: { communication: Communication }) {
  const { profile, actorProfile, impersonation, session } = useAuth();
  const status = recordingStatus(c, profile, actorProfile, Boolean(impersonation));
  if (!status || !session?.access_token || session.user.id !== actorProfile?.id) return null;
  if (status !== 'ready') return <RecordingNotice status={status} />;
  return (
    <RecordingPlayer
      key={`${session.user.id}:${c.workspace_id}:${c.id}`}
      id={c.id}
      date={formatDateTime(c.created_at)}
      token={session.access_token}
    />
  );
}

function RecordingNotice({ status }: { status: 'pending' | 'expired' }) {
  return (
    <p className="mt-1 text-xs text-muted-foreground" role="status">
      {status === 'pending' ? 'Enregistrement en préparation' : 'Enregistrement expiré'}
    </p>
  );
}

type PlayerState = 'idle' | 'loading' | RecordingError | { src: string };

function RecordingPlayer({ id, date, token }: { id: string; date: string; token: string }) {
  const [state, setState] = useState<PlayerState>('idle');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function close(next: 'idle' | 'unavailable') {
    request.current?.abort();
    request.current = null;
    setState(next);
  }

  async function open() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setState('loading');
    try {
      const result = await loadOnoffRecording(
        supabaseUrl, import.meta.env.VITE_SUPABASE_ANON_KEY, token, id, controller.signal,
      );
      if (controller.signal.aborted) return;
      if (typeof result === 'string') {
        request.current = null;
        setState(result);
        return;
      }
      const src = URL.createObjectURL(result);
      controller.signal.addEventListener('abort', () => URL.revokeObjectURL(src), { once: true });
      setState({ src });
    } catch {
      if (!controller.signal.aborted) close('unavailable');
    }
  }

  if (state === 'missing' || state === 'forbidden') return null;
  if (state === 'pending' || state === 'expired') return <RecordingNotice status={state} />;
  if (state === 'idle' || state === 'unavailable') {
    return (
      <div className="mt-2">
        {state === 'unavailable' && (
          <p role="alert" className="mb-1 text-xs text-muted-foreground">Lecture indisponible pour le moment.</p>
        )}
        <Button type="button" size="sm" variant="outline" onClick={open}>
          <Headphones className="mr-2 h-4 w-4" aria-hidden="true" />
          {state === 'idle' ? 'Écouter l’appel' : 'Réessayer'}
          {state === 'unavailable' && <span className="sr-only"> la lecture de l’appel</span>}
          <span className="sr-only"> du {date}</span>
        </Button>
      </div>
    );
  }
  return (
    <div className="mt-2 flex max-w-md items-center gap-1">
      {state === 'loading' ? (
        <span role="status" className="text-xs text-muted-foreground">Chargement de l’appel…</span>
      ) : (
        <audio
          controls preload="none" src={state.src} aria-label={`Appel du ${date}`}
          controlsList="nodownload" className="min-w-0 flex-1" onError={() => close('unavailable')}
        />
      )}
      <Button
        type="button" size="icon" variant="ghost" className="shrink-0"
        aria-label={`Fermer le lecteur de l’appel du ${date}`} onClick={() => close('idle')}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
