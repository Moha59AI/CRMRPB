import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, ImagePlus, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PHOTO_SERIES_MAX, eligibleSeriesFiles, photoFrameSize, type PhotoBatchResult } from './photo-series-model';

type SeriesKind = 'avant' | 'apres';
type Captured = { id: string; file: File; url: string };
type CameraState = 'opening' | 'live' | 'paused' | 'unavailable';
const labels: Record<SeriesKind, string> = { avant: 'avant', apres: 'après' };

function releaseFrames(frames: Captured[]) {
  for (const frame of frames) URL.revokeObjectURL(frame.url);
}

/**
 * A single camera session, without a native-camera confirmation per picture.
 * Only the explicit final indexing action sends files, via the caller's
 * existing private upload path. The section selected at opening is frozen.
 */
export function PhotoSeriesButton({ kind, disabled, className, variant, children, onIndex }: {
  kind: SeriesKind;
  disabled?: boolean;
  className?: string;
  variant?: ButtonProps['variant'];
  children?: React.ReactNode;
  onIndex: (files: File[], kind: SeriesKind, onProgress: (done: number, total: number) => void) => Promise<PhotoBatchResult>;
}) {
  const [open, setOpen] = useState(false);
  const [seriesKind, setSeriesKind] = useState<SeriesKind>(kind);
  const [cameraState, setCameraState] = useState<CameraState>('paused');
  const [ready, setReady] = useState(false);
  const [frames, setFrames] = useState<Captured[]>([]);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [savedCount, setSavedCount] = useState(0);
  const [message, setMessage] = useState('');
  const [discard, setDiscard] = useState(false);
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const captured = useRef<Captured[]>([]);
  const cameraInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const isOpen = useRef(false);
  const shutterLock = useRef(false);
  const saveLock = useRef(false);
  const sessionKind = useRef(kind);

  const stopCamera = useCallback(() => {
    generation.current++;
    const active = stream.current;
    stream.current = null;
    active?.getTracks().forEach(track => track.stop());
    if (video.current) video.current.srcObject = null;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      isOpen.current = false;
      stopCamera();
      releaseFrames(captured.current);
      captured.current = [];
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!open) return;
    const pauseCamera = () => {
      stopCamera();
      setReady(false);
      setCameraState('paused');
    };
    const onVisibility = () => { if (document.visibilityState !== 'visible') pauseCamera(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', pauseCamera);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', pauseCamera);
    };
  }, [open, stopCamera]);

  const startCamera = useCallback(async () => {
    if (!isOpen.current || saveLock.current || shutterLock.current) return;
    stopCamera();
    const request = generation.current;
    setReady(false);
    setCameraState('opening');
    setMessage('');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraState('unavailable');
      setMessage('Caméra en série indisponible sur ce navigateur. Utilise l’appareil photo ou importe tes photos.');
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      });
      if (!mounted.current || !isOpen.current || request !== generation.current || document.visibilityState !== 'visible') {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      stream.current = media;
      media.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
        if (stream.current !== media || !mounted.current) return;
        stopCamera();
        setReady(false);
        setCameraState('paused');
      }));
      setCameraState('live');
      if (video.current) {
        video.current.srcObject = media;
        // The inline muted preview stays in the CRM, including on iPhone.
        await video.current.play();
      }
    } catch {
      if (!mounted.current || !isOpen.current || request !== generation.current) return;
      stopCamera();
      setReady(false);
      setCameraState('unavailable');
      setMessage('Impossible d’activer la caméra. Autorise-la sur ce site, ou utilise l’appareil photo / la galerie.');
    }
  }, [stopCamera]);

  const bindVideo = useCallback((element: HTMLVideoElement | null) => {
    video.current = element;
    if (element && stream.current) {
      const current = stream.current;
      element.srcObject = current;
      void element.play().catch(() => {
        if (mounted.current && isOpen.current && video.current === element && stream.current === current) {
          stopCamera();
          setReady(false);
          setCameraState('unavailable');
          setMessage('Aperçu caméra indisponible. Réessaie ou importe tes photos.');
        }
      });
    }
  }, [stopCamera]);

  function updateFrames(next: Captured[]) {
    captured.current = next;
    setFrames(next);
  }

  function addFiles(files: File[]) {
    if (!files.length || !mounted.current || !isOpen.current || saveLock.current) return;
    try {
      const accepted = eligibleSeriesFiles(files, captured.current.length);
      const next = accepted.map(file => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) }));
      updateFrames([...captured.current, ...next]);
      setDiscard(false);
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Photo indisponible.');
    }
  }

  async function takePhoto() {
    if (shutterLock.current || saveLock.current || !ready || !stream.current || !video.current || captured.current.length >= PHOTO_SERIES_MAX) return;
    shutterLock.current = true;
    setCapturing(true);
    setMessage('');
    try {
      const source = video.current;
      const size = photoFrameSize(source.videoWidth, source.videoHeight);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext('2d');
      if (!context) throw Error('Impossible de prendre la photo.');
      context.drawImage(source, 0, 0, size.width, size.height);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        result => result?.size ? resolve(result) : reject(Error('Photo non capturée. Réessaie.')), 'image/jpeg', 0.9,
      ));
      if (mounted.current && isOpen.current)
        addFiles([new File([blob], 'photo-intervention.jpg', { type: 'image/jpeg' })]);
    } catch (error) {
      if (mounted.current && isOpen.current) setMessage(error instanceof Error ? error.message : 'Photo non capturée.');
    } finally {
      shutterLock.current = false;
      if (mounted.current) setCapturing(false);
    }
  }

  function closeSeries() {
    stopCamera();
    isOpen.current = false;
    releaseFrames(captured.current);
    updateFrames([]);
    setReady(false);
    setDiscard(false);
    setMessage('');
    setOpen(false);
  }

  function requestClose() {
    if (saveLock.current || shutterLock.current) return;
    if (captured.current.length) {
      setDiscard(true);
      return;
    }
    closeSeries();
  }

  function openSeries() {
    if (disabled || isOpen.current) return;
    sessionKind.current = kind;
    setSeriesKind(kind);
    setSavedCount(0);
    setDiscard(false);
    isOpen.current = true;
    setOpen(true);
    // Open the dialog first. On iOS, requesting the stream while its video
    // is still mounting/hidden can produce a stalled or black preview.
    // The start button is a separate, explicit camera activation gesture.
    setCameraState('paused');
  }

  async function indexSeries() {
    if (saveLock.current || shutterLock.current || !captured.current.length || disabled) return;
    saveLock.current = true;
    const batch = [...captured.current];
    setSaving(true);
    setProgress({ done: 0, total: batch.length });
    setDiscard(false);
    setMessage('');
    stopCamera();
    setReady(false);
    setCameraState('paused');
    try {
      const result = await onIndex(batch.map(frame => frame.file), sessionKind.current, (done, total) => {
        if (mounted.current && isOpen.current) setProgress({ done, total });
      });
      if (!mounted.current || !isOpen.current) return;
      const failures = new Set(result.failed);
      const failedFrames = batch.filter(frame => failures.has(frame.file));
      releaseFrames(batch.filter(frame => !failures.has(frame.file)));
      updateFrames(failedFrames);
      setSavedCount(count => count + result.saved);
      if (!failedFrames.length) {
        closeSeries();
      } else {
        setMessage(`${result.saved}/${batch.length} enregistrée(s). ${failedFrames.length} photo(s) conservée(s) pour réessayer. ${result.errors.join(' ')}`);
      }
    } catch (error) {
      // Do not discard the local series when upload is unconfirmed.
      if (mounted.current && isOpen.current)
        setMessage(error instanceof Error ? error.message : 'Envoi non confirmé. Les photos sont encore dans la série.');
    } finally {
      saveLock.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  const changed = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (files.length) addFiles(files);
  };
  const full = frames.length >= PHOTO_SERIES_MAX;
  const label = labels[seriesKind];
  return <>
    <Button type="button" className={className} variant={variant} disabled={disabled} onClick={openSeries}>{children ?? <><Camera className="size-4 shrink-0" aria-hidden /> Photos {labels[kind]}</>}</Button>
    <Dialog open={open} onOpenChange={next => { if (!next) requestClose(); }}>
      <DialogContent className="gap-3 sm:max-w-xl" onPointerDownOutside={event => event.preventDefault()} onEscapeKeyDown={event => { if (frames.length || saving || capturing) { event.preventDefault(); requestClose(); } }}>
        <DialogHeader>
          <DialogTitle>Photos {label} en série</DialogTitle>
          <DialogDescription>Prends tous les clichés, puis indexe la série en une fois dans ce rendez-vous.</DialogDescription>
        </DialogHeader>
        <div className="relative flex min-h-32 items-center justify-center overflow-hidden rounded-xl bg-black">
          <video ref={bindVideo} autoPlay muted playsInline aria-label="Aperçu caméra" className="w-full max-h-[43dvh] min-h-32 object-contain"
            onPlaying={event => setReady(!!event.currentTarget.videoWidth && !!event.currentTarget.videoHeight)}
            onLoadedData={event => setReady(!!event.currentTarget.videoWidth && !!event.currentTarget.videoHeight)}
            onPause={() => setReady(false)} />
          {cameraState === 'opening' && <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-black/70 p-4 text-sm text-white"><Loader2 className="size-5 animate-spin" aria-hidden /> Ouverture de la caméra…</p>}
          {(cameraState === 'unavailable' || cameraState === 'paused') && <p className="absolute inset-0 flex items-center justify-center bg-black/70 px-4 py-6 text-center text-sm text-white">{saving ? 'Indexation de la série…' : cameraState === 'unavailable' ? 'Aperçu caméra indisponible' : 'Caméra en série prête à activer'}</p>}
          <span className="absolute left-2 top-2 rounded-full bg-black/70 px-3 py-1 text-xs font-semibold text-white" role="status">{frames.length} / {PHOTO_SERIES_MAX} clichés</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>{savedCount ? `${savedCount} déjà indexée(s) · ` : ''}{frames.length} en attente</span>{full && <span>Limite atteinte</span>}</div>
        {frames.length > 0 && <ul aria-label="Photos de la série" className="flex max-w-full gap-2 overflow-x-auto pb-1">
          {frames.map((frame, index) => <li key={frame.id} className="relative shrink-0">
            <img src={frame.url} alt={`Cliché ${index + 1}`} className="size-16 rounded-lg bg-muted object-cover" />
            <Button type="button" variant="secondary" size="icon" className="absolute -right-0.5 -top-0.5 size-7 rounded-full p-0" disabled={saving || capturing} aria-label={`Retirer le cliché ${index + 1}`}
              onClick={() => { releaseFrames([frame]); updateFrames(captured.current.filter(item => item.id !== frame.id)); setDiscard(false); setMessage(''); }}><Trash2 className="size-3.5" aria-hidden /></Button>
          </li>)}
        </ul>}
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden disabled={saving || capturing || full} aria-label="Appareil photo de secours" onChange={changed} />
        <input ref={importInput} type="file" accept="image/*" multiple hidden disabled={saving || capturing || full} aria-label="Importer dans la série" onChange={changed} />
        {cameraState === 'live' && <Button type="button" size="lg" className="min-h-12 w-full gap-2 rounded-xl" disabled={!ready || capturing || saving || full || !!disabled} onClick={() => void takePhoto()}>
          {capturing ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Camera className="size-5" aria-hidden />} Prendre une photo
        </Button>}
        {!saving && cameraState !== 'live' && cameraState !== 'opening' && <Button type="button" className="min-h-11 w-full gap-2" disabled={full || !!disabled} onClick={() => void startCamera()}><RotateCcw className="size-4" aria-hidden /> Activer la caméra en série</Button>}
        {!saving && <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="min-h-11 gap-1 px-2 text-xs" disabled={full || capturing || !!disabled} onClick={() => { stopCamera(); setReady(false); setCameraState('paused'); cameraInput.current?.click(); }}><Camera className="size-4 shrink-0" aria-hidden /> Appareil photo</Button>
          <Button type="button" variant="outline" className="min-h-11 gap-1 px-2 text-xs" disabled={full || capturing || !!disabled} onClick={() => { stopCamera(); setReady(false); setCameraState('paused'); importInput.current?.click(); }}><ImagePlus className="size-4 shrink-0" aria-hidden /> Galerie</Button>
        </div>}
        {message && <p role="alert" className="rounded-lg border border-border bg-muted p-2 text-xs leading-relaxed">{message}</p>}
        {discard && <div role="alert" className="space-y-2 rounded-lg border border-border bg-muted p-2 text-xs">
          <p>Abandonner les {frames.length} photo(s) non enregistrée(s) ?</p>
          <div className="grid grid-cols-2 gap-2"><Button type="button" variant="outline" size="sm" onClick={() => setDiscard(false)}>Continuer</Button><Button type="button" variant="destructive" size="sm" onClick={closeSeries}>Abandonner</Button></div>
        </div>}
        <Button type="button" variant={cameraState === 'live' ? 'secondary' : 'default'} className="min-h-12 w-full gap-2 rounded-xl" disabled={!frames.length || capturing || saving || !!disabled} onClick={() => void indexSeries()}>
          {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {saving ? `Indexation ${progress.done}/${progress.total}…` : `Terminer et indexer (${frames.length})`}
        </Button>
        <p className="text-center text-[11px] text-muted-foreground">Les photos restent privées dans le CRM.</p>
      </DialogContent>
    </Dialog>
  </>;
}
