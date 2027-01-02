import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Download, Eye, ImagePlus, Loader2, LockKeyhole } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/features/auth/auth-context';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { evidenceLabel } from '@/features/calendar/readiness-status';
import { LIBELLE_STATUT_RDV } from '@/features/calendar/statut-rendez-vous';
import { PhotoSeriesButton } from './photo-series';
import { uploadPhotoBatch, type PhotoBatchResult } from './photo-series-model';
import type { AppointmentStatus, Profile } from '@/types';
import {
  canReadPhotoAppointment, canUploadPhotoAppointment, listPhotoAppointments, listPilotPhotos, photoDossierAppointmentsKey,
  photoKey, uploadInterventionPhoto, type PhotoAppointment, type PhotoKind,
} from './photos-intervention-service';

type Actor = Pick<Profile, 'id' | 'workspace_id' | 'role'>;
type Photo = Awaited<ReturnType<typeof listPilotPhotos>>[number];

const kinds = ['avant', 'apres', 'kilometrage'] as const;
const labelKind: Record<PhotoKind, string> = { avant: 'Avant', apres: 'Après', kilometrage: 'Kilométrage' };
const rdvDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const takenDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function labelRendezVous(rdv: PhotoAppointment) {
  return `${rdvDate.format(new Date(rdv.start_time))} · ${rdv.at_workshop === true ? 'Atelier' : rdv.at_workshop === false ? 'Domicile / mobile' : 'Lieu non renseigné'} · ${LIBELLE_STATUT_RDV[rdv.status as AppointmentStatus] ?? rdv.status}`;
}

function SectionPhotos({ children }: { children: React.ReactNode }) {
  return <section className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4" aria-label="Photos de l’intervention">
    <div className="flex items-start gap-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Camera className="size-5" aria-hidden /></span>
      <div className="min-w-0">
        <h3 className="text-sm font-bold">Photos de l’intervention</h3>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Avant, après et compteur kilométrique : des preuves distinctes, sans changer le dossier ni son kilométrage.</p>
      </div>
    </div>
    {children}
    <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground"><LockKeyhole className="mt-0.5 size-3.5 shrink-0" aria-hidden /> Stockage privé du CRM. Les photos ne sont pas envoyées automatiquement à Onify.</p>
  </section>;
}

/** Staff Documents tab. An exact appointment must be selected when there are
 * several visits, to avoid attaching pictures to the wrong intervention. */
export function PhotosInterventionFiche({ dossierId }: { dossierId: string }) {
  const { actorProfile, impersonation } = useAuth();
  if (!actorProfile || impersonation || !['admin', 'manager', 'advisor'].includes(actorProfile.role)) return null;
  return <PhotosInterventionDossier key={`${actorProfile.workspace_id}:${actorProfile.id}:${dossierId}`} dossierId={dossierId} actor={actorProfile} />;
}

function PhotosInterventionDossier({ dossierId, actor }: { dossierId: string; actor: Actor }) {
  const [selectedId, setSelectedId] = useState('');
  const appointments = useQuery({ queryKey: photoDossierAppointmentsKey(actor.workspace_id, dossierId, actor.id),
    queryFn: () => listPhotoAppointments(actor.workspace_id, dossierId) });
  const eligible = appointments.data?.filter((rdv) => canReadPhotoAppointment(rdv, actor)) ?? [];
  const selected = eligible.find(rdv => rdv.id === selectedId) ?? (eligible.length === 1 ? eligible[0] : null);
  return <SectionPhotos>
    {appointments.isPending ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Chargement des rendez-vous…</p>
      : appointments.isError ? <div role="alert" className="rounded-lg border border-border p-3 text-xs">Impossible de charger les rendez-vous. <Button type="button" size="sm" variant="link" onClick={() => void appointments.refetch()}>Réessayer</Button></div>
      : !eligible.length ? <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">Aucun rendez-vous d’intervention rattaché à cette fiche. Rattache d’abord le rendez-vous dans le planning pour enregistrer ses photos.</p>
      : <>
        {eligible.length > 1 ? <label className="block space-y-1 text-xs font-medium">
          <span>Intervention concernée</span>
          <select className="min-h-11 w-full rounded-lg border border-input bg-background px-2.5 text-sm" value={selected?.id ?? ''} onChange={(event) => setSelectedId(event.target.value)}>
            <option value="">Choisir le rendez-vous</option>
            {eligible.map(rdv => <option key={rdv.id} value={rdv.id}>{labelRendezVous(rdv)}</option>)}
          </select>
        </label> : selected && <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs font-medium text-muted-foreground">{labelRendezVous(selected)}</p>}
        {selected ? <PhotoControls key={selected.id} appointment={selected} actor={actor} /> : <p className="text-xs text-muted-foreground">Sélectionne le rendez-vous exact avant de prendre ou importer les photos.</p>}
      </>}
  </SectionPhotos>;
}

/** Technicians can capture evidence on any intervention in their shared planning.
 * Other appointment actions still have their original permissions. */
export function PhotosRendezVousPlanning({ appointment }: { appointment: PhotoAppointment }) {
  const { actorProfile, impersonation } = useAuth();
  if (!actorProfile || impersonation || !canReadPhotoAppointment(appointment, actorProfile)) return null;
  return <SectionPhotos><PhotoControls key={`${actorProfile.id}:${appointment.id}`} appointment={appointment} actor={actorProfile} compact /></SectionPhotos>;
}

function PhotoControls({ appointment, actor, compact = false }: { appointment: PhotoAppointment; actor: Actor; compact?: boolean }) {
  const queryClient = useQueryClient();
  const canUpload = canUploadPhotoAppointment(appointment, actor);
  const [sending, setSending] = useState<{ kind: PhotoKind; done: number; total: number } | null>(null);
  const lock = useRef(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [preview, setPreview] = useState<{ url: string; kind: PhotoKind } | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  const photos = useQuery({
    queryKey: [...photoKey(appointment.id), actor.workspace_id, actor.id],
    queryFn: () => listPilotPhotos([appointment.id], actor.workspace_id),
    refetchInterval: 10000,
  });

  async function ajouter(files: File[], kind: PhotoKind, onProgress?: (done: number, total: number) => void): Promise<PhotoBatchResult> {
    if (!files.length) return { saved: 0, failed: [], errors: [] };
    if (lock.current || !canUpload) return { saved: 0, failed: files, errors: ['Le rendez-vous ne permet pas cet envoi.'] };
    lock.current = true;
    setSending({ kind, done: 0, total: files.length });
    setMessage(null);
    try {
      // Keep exactly the same private upload and fresh appointment check for
      // EVERY photo, whether captured in a series or selected from the gallery.
      const result = await uploadPhotoBatch(files, file =>
        uploadInterventionPhoto({ appointmentId: appointment.id, expectedLeadId: appointment.lead_id, expectedCaseId: appointment.case_id, actor, kind, file }),
        (done, total) => {
          if (active.current) setSending({ kind, done, total });
          onProgress?.(done, total);
        });
      if (active.current) {
        setMessage({ text: result.failed.length
          ? `${result.saved}/${files.length} photo(s) ${labelKind[kind].toLowerCase()} enregistrée(s). ${result.failed.length} échec(s) : ${result.errors.join(' ')}`
          : `${result.saved} photo(s) ${labelKind[kind].toLowerCase()} enregistrée(s) dans cette intervention.`, error: result.failed.length > 0 });
      }
      return result;
    } finally {
      lock.current = false;
      if (active.current) setSending(null);
      void queryClient.invalidateQueries({ queryKey: photoKey(appointment.id) });
      if (appointment.lead_id) void queryClient.invalidateQueries({ queryKey: ['photos-intervention-pilote-fiche', appointment.lead_id] });
    }
  }

  async function ouvrir(photo: Photo, kind: PhotoKind, download = false) {
    if (openingId) return;
    setMessage(null);
    // Never use a public URL for private intervention evidence.
    if (!photo.storage_path.startsWith(`${actor.workspace_id}/${appointment.id}/`)) {
      setMessage({ text: 'Cette photo ne correspond pas au rendez-vous sélectionné.', error: true }); return;
    }
    setOpeningId(photo.id);
    try {
      const { data, error } = await supabase.storage.from('intervention-photos').download(photo.storage_path);
      if (error || !data || !data.size) throw Error('Photo indisponible. Réessaie dans un instant.');
      if (!active.current) return;
      const url = URL.createObjectURL(data);
      if (download) {
        const link = document.createElement('a');
        link.href = url; link.download = `photo-${kind}-intervention.jpg`;
        document.body.appendChild(link); link.click(); link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      } else setPreview({ url, kind });
    } catch (error) {
      if (active.current) setMessage({ text: error instanceof Error ? error.message : 'Photo indisponible.', error: true });
    } finally { if (active.current) setOpeningId(null); }
  }

  return <div className="space-y-3">
    {!canUpload && <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">{!(appointment.lead_id || appointment.case_id)
      ? 'Rendez-vous non rattaché à une fiche client : aucune nouvelle photo ne peut être envoyée.'
      : 'Consultation uniquement pour ce rendez-vous.'}</p>}
    {photos.isPending && <p role="status" className="text-xs text-muted-foreground">Chargement des photos…</p>}
    {photos.isError && <p role="alert" className="text-xs text-urgent">Impossible de vérifier les photos enregistrées. <Button type="button" variant="link" size="sm" onClick={() => void photos.refetch()}>Réessayer</Button></p>}
    <div className="rounded-xl border border-border bg-muted/30 p-3">
      <h4 className="mb-2 text-sm font-semibold">Suivi des preuves du rendez-vous</h4>
      {kinds.map(kind => <div key={kind} className="flex items-start justify-between gap-2 py-1 text-xs">
        <span className="text-muted-foreground">Photo {labelKind[kind].toLowerCase()}</span>
        <span className="text-right font-medium">{evidenceLabel(photos.data?.filter(photo => photo.kind === kind).length, photos.isError)}</span>
      </div>)}
      <p className="mt-1 text-xs text-muted-foreground">Enregistrement CRM uniquement ; ni indexation Onify ni kilométrage numérique confirmés.</p>
    </div>
    <div className={cn("grid min-w-0 gap-3", !compact && "sm:grid-cols-2 xl:grid-cols-3")}>
      {kinds.map(kind => <PhotoGroup key={kind} kind={kind} items={photos.isError ? undefined : photos.data?.filter(photo => photo.kind === kind)}
        photoError={photos.isError} canUpload={canUpload} busy={!!sending}
        onFiles={(files, onProgress) => ajouter(files, kind, onProgress)} openingId={openingId}
        onOpen={photo => void ouvrir(photo, kind)} onDownload={photo => void ouvrir(photo, kind, true)} />)}
    </div>
    {sending && <p role="status" className="flex items-center gap-2 rounded-lg bg-muted p-2.5 text-xs"><Loader2 className="size-4 animate-spin" aria-hidden /> Envoi {labelKind[sending.kind].toLowerCase()} : {sending.done}/{sending.total}…</p>}
    {message && <p role={message.error ? 'alert' : 'status'} className={cn('rounded-lg border p-2.5 text-xs leading-relaxed', message.error ? 'border-urgent/25 bg-urgent-soft' : 'border-done/25 bg-done-soft text-done')}>{message.text}</p>}
    <Dialog open={!!preview} onOpenChange={open => { if (!open) setPreview(null); }}>
      <DialogContent className="max-w-[calc(100vw-1.5rem)] sm:max-w-2xl">
        <DialogHeader><DialogTitle>Photo {preview && labelKind[preview.kind].toLowerCase()}</DialogTitle><DialogDescription>Image enregistrée dans ce rendez-vous, accès privé.</DialogDescription></DialogHeader>
        {preview && <img src={preview.url} alt={`Photo ${labelKind[preview.kind].toLowerCase()} de l’intervention`} className="max-h-[70vh] w-full rounded-lg object-contain" />}
      </DialogContent>
    </Dialog>
  </div>;
}

function PhotoGroup({ kind, items, photoError, canUpload, busy, onFiles, openingId, onOpen, onDownload }: {
  kind: PhotoKind; items?: Photo[]; photoError: boolean; canUpload: boolean; busy: boolean;
  onFiles: (files: File[], onProgress?: (done: number, total: number) => void) => Promise<PhotoBatchResult>; openingId: string | null; onOpen: (photo: Photo) => void; onDownload: (photo: Photo) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const label = labelKind[kind];
  const changed = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (files.length) void onFiles(files);
  };
  return <div className="min-w-0 rounded-xl border border-border bg-muted/30 p-3">
    <div className="mb-2 flex items-center justify-between gap-2">
      <h4 className="flex items-center gap-1.5 text-sm font-bold"><span className={cn('size-2 rounded-full', kind === 'avant' ? 'bg-due' : kind === 'apres' ? 'bg-done' : 'bg-primary')} aria-hidden /> {label}</h4>
      <span className="rounded-full bg-background px-2 py-1 text-[11px] font-semibold tabular-nums">{photoError || !items ? '—' : items.length} photo{items?.length === 1 ? '' : 's'}</span>
    </div>
    {kind === 'kilometrage' && <p className="mb-2 text-xs text-muted-foreground">Photographie le compteur lisible. Le kilométrage saisi reste inchangé.</p>}
    {canUpload && <div className="space-y-2">
      {/* The native camera must stay available outside any dialog and without a
          getUserMedia permission request, including in an installed iOS web app. */}
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden disabled={busy} aria-label={`Appareil photo ${label.toLowerCase()}`} onChange={changed} />
      <input ref={importRef} type="file" accept="image/*" multiple hidden disabled={busy} aria-label={`Importer photos ${label.toLowerCase()}`} onChange={changed} />
      <Button type="button" className="min-h-11 w-full gap-2 rounded-lg" disabled={busy} onClick={() => camera.current?.click()}><Camera className="size-4 shrink-0" aria-hidden /> Photo {label.toLowerCase()}</Button>
      {kind !== 'kilometrage' && <PhotoSeriesButton kind={kind} disabled={busy} variant="outline" className="min-h-11 w-full gap-2 rounded-lg" onIndex={(files, _seriesKind, onProgress) => onFiles(files, onProgress)}><Camera className="size-4 shrink-0" aria-hidden /> Photos {label.toLowerCase()} en série</PhotoSeriesButton>}
      <Button type="button" variant="outline" className="min-h-11 w-full gap-2 rounded-lg" disabled={busy} onClick={() => importRef.current?.click()}><ImagePlus className="size-4 shrink-0" aria-hidden /> Importer {label.toLowerCase()}</Button>
    </div>}
    {items?.length ? <ul className="mt-3 space-y-2">
      {items.map((photo, i) => <li key={photo.id} className="min-w-0 rounded-lg border border-border bg-card p-2">
        <p className="text-xs font-medium">Photo {label.toLowerCase()} {i + 1}</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{takenDate.format(new Date(photo.created_at))}</p>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <Button type="button" size="sm" variant="outline" className="min-h-10 gap-1 rounded-lg px-1.5 text-xs" disabled={!!openingId} onClick={() => onOpen(photo)}
            aria-label={`Voir photo ${label.toLowerCase()} ${i + 1}`}><Eye className="size-3.5 shrink-0" aria-hidden /> Voir</Button>
          <Button type="button" size="sm" variant="outline" className="min-h-10 gap-1 rounded-lg px-1.5 text-xs" disabled={!!openingId} onClick={() => onDownload(photo)}
            aria-label={`Télécharger photo ${label.toLowerCase()} ${i + 1}`}><Download className="size-3.5 shrink-0" aria-hidden /> Télécharger</Button>
        </div>
      </li>)}
    </ul> : items && !photoError ? <p className="mt-2.5 text-[11px] text-muted-foreground">Aucune photo {label.toLowerCase()} enregistrée.</p> : null}
  </div>;
}
