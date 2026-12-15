import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { CircleAlert, Pencil, Plus } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ChampAdresse } from '@/components/ChampAdresse';
import { profileName } from '@/features/leads/lead-shared';
import { fetchLeads } from '@/services/leads-service';
import { fetchCases } from '@/services/cases-service';
import { chercherConflits, journeeDe, type ConflitRendezVous } from '@/services/disponibilite-service';
import type { AdresseNormalisee } from '@/services/adresse-service';
import type { Appointment, Lead, Profile, WindscreenCase } from '@/types';

const SANS_CONSEILLER = '__aucun__';
const formatTime = (iso: string) => format(new Date(iso), 'HH:mm');

// ---------------------------------------------------------------------------
// Create / edit appointment dialog
// ---------------------------------------------------------------------------

const appointmentSchema = z
  .object({
    title: z.string().min(1, 'Le titre est requis'),
    description: z.string().optional(),
    date: z.string().min(1, 'La date est requise'),
    startTime: z.string().min(1, "L'heure de début est requise"),
    endTime: z.string().min(1, "L'heure de fin est requise"),
    address: z.string().optional(),
    type: z.enum(['intervention', 'call', 'meeting', 'other']),
    at_workshop: z.boolean(),
    assigned_user_id: z.string().optional(),
    linkType: z.enum(['none', 'case', 'lead']),
    caseId: z.string().optional(),
    leadId: z.string().optional(),
  })
  .refine((data) => data.startTime < data.endTime, {
    message: "L'heure de fin doit être postérieure à l'heure de début",
    path: ['endTime'],
  });

type AppointmentFormValues = z.infer<typeof appointmentSchema>;

function appointmentFormValues(appointment?: Appointment | null): AppointmentFormValues {
  if (!appointment) {
    return {
      title: '',
      description: '',
      date: format(new Date(), 'yyyy-MM-dd'),
      startTime: '09:00',
      endTime: '10:00',
      address: '',
      type: 'intervention',
      at_workshop: false,
      assigned_user_id: '',
      linkType: 'none',
      caseId: '',
      leadId: '',
    };
  }

  return {
    title: appointment.title,
    description: appointment.description ?? '',
    date: format(new Date(appointment.start_time), 'yyyy-MM-dd'),
    startTime: format(new Date(appointment.start_time), 'HH:mm'),
    endTime: format(new Date(appointment.end_time), 'HH:mm'),
    address: appointment.address ?? '',
    type: appointment.type,
    at_workshop: appointment.type === 'intervention' && appointment.at_workshop === true,
    assigned_user_id: appointment.assigned_user_id ?? '',
    linkType: appointment.lead_id ? 'lead' : appointment.case_id ? 'case' : 'none',
    caseId: appointment.case_id ?? '',
    leadId: appointment.lead_id ?? '',
  };
}

export function AppointmentDialog({
  open,
  onOpenChange,
  profiles,
  onSave,
  saving,
  initialLeadId,
  ficheIntervention,
  appointment,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  profiles: Profile[];
  onSave: (data: Partial<Appointment>) => void;
  saving: boolean;
  /** Fourni depuis une fiche lead : le client et son adresse sont preselectionnes. */
  initialLeadId?: string;
  /** Seule la fiche peut renseigner le lieu « atelier ». */
  ficheIntervention?: Lead;
  /** Rendez-vous pre-rempli quand le formulaire est ouvert en modification. */
  appointment?: Appointment | null;
}) {
  const editing = Boolean(appointment);
  const form = useForm<AppointmentFormValues>({
    resolver: zodResolver(appointmentSchema),
    defaultValues: appointmentFormValues(appointment),
  });

  // Signale que l'adresse ne vient pas d'une saisie : elle a ete reprise de la
  // fiche du lead, et reste modifiable.
  const [adresseReprise, setAdresseReprise] = useState(false);

  /** Lieu retenu, avec ses coordonnees pour la carte des interventions. */
  const [lieu, setLieu] = useState<AdresseNormalisee | null>(null);

  useEffect(() => {
    if (!open) return;
    form.reset(appointmentFormValues(appointment));
    setAdresseReprise(false);
    setLieu(appointment && (
      appointment.address
      || appointment.latitude != null
      || appointment.longitude != null
    ) ? {
        address: appointment.address,
        postal_code: null,
        city: null,
        citycode: appointment.citycode,
        latitude: appointment.latitude,
        longitude: appointment.longitude,
        geo_precision: appointment.geo_precision,
      } : null);
  }, [appointment, form, open]);

  const leadsQuery = useQuery<Lead[], Error>({
    queryKey: ['calendar', 'leads'],
    queryFn: () => fetchLeads({}),
    enabled: open && !ficheIntervention,
  });

  const casesQuery = useQuery<WindscreenCase[], Error>({
    queryKey: ['calendar', 'cases'],
    queryFn: () => fetchCases({}),
    enabled: open && !ficheIntervention,
  });

  function handleSubmit(values: AppointmentFormValues) {
    if (ficheIntervention && values.type === 'intervention' && values.at_workshop && !values.address?.trim()) {
      form.setError('address', { message: 'Renseigne l’adresse de l’atelier avant de créer le RDV.' });
      document.getElementById('appt-addr')?.focus();
      return;
    }

    const startDateTime = new Date(`${values.date}T${values.startTime}`);
    const endDateTime = new Date(`${values.date}T${values.endTime}`);
    const associationInchangee = Boolean(appointment && (
      (values.linkType === 'lead' && values.leadId === appointment.lead_id)
      || (values.linkType === 'case' && values.caseId === appointment.case_id)
      || (values.linkType === 'none' && !appointment.lead_id && !appointment.case_id)
    ));

    const donnees: Partial<Appointment> = {
      title: values.title,
      description: values.description || null,
      start_time: startDateTime.toISOString(),
      end_time: endDateTime.toISOString(),
      address: values.address || null,
      type: values.type,
      assigned_user_id: values.assigned_user_id || null,
      // Certains rendez-vous Onify portent a la fois un lead et un dossier.
      // Modifier uniquement l'heure ne doit pas effacer cette seconde liaison.
      case_id: associationInchangee
        ? appointment?.case_id ?? null
        : values.linkType === 'case' && values.caseId ? values.caseId : null,
      lead_id: ficheIntervention?.id ?? (associationInchangee
        ? appointment?.lead_id ?? null
        : values.linkType === 'lead' && values.leadId ? values.leadId : null),

      // Coordonnées du lieu du rendez-vous. Sans elles, la carte devrait
      // emprunter celles du client — un autre endroit dès que l'intervention
      // n'a pas lieu à son domicile.
      latitude: lieu?.latitude ?? null,
      longitude: lieu?.longitude ?? null,
      citycode: lieu?.citycode ?? null,
      geo_precision: lieu?.geo_precision ?? null,
    };
    if (ficheIntervention) donnees.at_workshop = values.type === 'intervention' && values.at_workshop;
    else if (values.type !== 'intervention') donnees.at_workshop = false;
    if (!appointment) donnees.status = 'scheduled';
    onSave(donnees);
  }

  function handleOpenChange(v: boolean) {
    if (!v) {
      form.reset(appointmentFormValues());
      setAdresseReprise(false);
      setLieu(null);
    }
    onOpenChange(v);
  }

  const linkType = form.watch('linkType');
  const rdvAtelier = form.watch('type') === 'intervention' && form.watch('at_workshop');
  const errors = form.formState.errors;

  // ---- Disponibilite de l'intervenant ----
  const date = form.watch('date');
  const heureDebut = form.watch('startTime');
  const heureFin = form.watch('endTime');
  const intervenant = form.watch('assigned_user_id');

  const creneau = useMemo(() => {
    if (!date || !heureDebut || !heureFin) return null;
    const debut = new Date(`${date}T${heureDebut}`);
    const fin = new Date(`${date}T${heureFin}`);
    if (Number.isNaN(debut.getTime()) || Number.isNaN(fin.getTime())) return null;
    if (fin <= debut) return null;
    return { debut: debut.toISOString(), fin: fin.toISOString() };
  }, [date, heureDebut, heureFin]);

  const conflitsQuery = useQuery<ConflitRendezVous[], Error>({
    queryKey: ['conflits', creneau?.debut, creneau?.fin, intervenant, appointment?.id],
    queryFn: () => chercherConflits({
      debut: creneau!.debut,
      fin: creneau!.fin,
      assignedUserId: intervenant,
      ignorerId: appointment?.id,
    }),
    enabled: open && Boolean(creneau) && Boolean(intervenant),
  });

  const journeeQuery = useQuery<ConflitRendezVous[], Error>({
    queryKey: ['journee', date, intervenant],
    queryFn: () => journeeDe({ date, assignedUserId: intervenant }),
    enabled: open && Boolean(date) && Boolean(intervenant),
  });

  const conflits = conflitsQuery.data ?? [];
  const journee = (journeeQuery.data ?? []).filter((r) => (
    r.id !== appointment?.id && !conflits.some((c) => c.id === r.id)
  ));

  /**
   * Choisir un lead remplit l'adresse et le titre.
   *
   * On ne remplace jamais une adresse deja saisie : elle a ete tapee pour ce
   * rendez-vous-la, et l'ecraser ferait perdre l'information sans prevenir.
   */
  const reprendreDuLead = useCallback((leadId: string) => {
    const lead = ficheIntervention?.id === leadId
      ? ficheIntervention
      : (leadsQuery.data ?? []).find((l) => l.id === leadId);
    if (!lead) return;

    const adresseDifferente = Boolean(
      lead.intervention_address || lead.intervention_postal_code || lead.intervention_city,
    );
    const adresse = adresseDifferente
      ? [lead.intervention_address, lead.intervention_postal_code, lead.intervention_city].filter(Boolean).join(' ')
      : [lead.address, lead.postal_code, lead.city].filter(Boolean).join(' ');
    if (adresse && !form.getValues('at_workshop') && !form.getValues('address')?.trim()) {
      form.setValue('address', adresse);
      setAdresseReprise(true);

      // On reprend aussi le point : c'est la meme adresse, deja localisee sur
      // la fiche. Sans lui, le rendez-vous naitrait sans position.
      setLieu({
        address: adresseDifferente ? lead.intervention_address : lead.address,
        postal_code: adresseDifferente ? lead.intervention_postal_code : lead.postal_code,
        city: adresseDifferente ? lead.intervention_city : lead.city,
        citycode: (adresseDifferente ? lead.intervention_citycode : lead.citycode) ?? null,
        latitude: (adresseDifferente ? lead.intervention_latitude : lead.latitude) ?? null,
        longitude: (adresseDifferente ? lead.intervention_longitude : lead.longitude) ?? null,
        geo_precision: (adresseDifferente ? lead.intervention_geo_precision : lead.geo_precision) ?? null,
      });
    }

    if (!form.getValues('title')?.trim()) {
      const nom = [lead.first_name, lead.last_name].filter(Boolean).join(' ');
      form.setValue('title', nom ? `Intervention — ${nom}` : 'Intervention');
    }
  }, [ficheIntervention, form, leadsQuery.data]);

  useEffect(() => {
    const id = ficheIntervention?.id ?? initialLeadId;
    if (!open || !id || (!ficheIntervention && !leadsQuery.data)) return;
    form.setValue('linkType', 'lead');
    form.setValue('leadId', id);
    reprendreDuLead(id);
  }, [ficheIntervention, form, initialLeadId, leadsQuery.data, open, reprendreDuLead]);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? 'Modifier le rendez-vous' : 'Nouveau rendez-vous'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Modifiez directement la date, les horaires, le lieu ou l’affectation.'
              : 'Planifier un rendez-vous ou une intervention.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
          {/* Title */}
          <div className="space-y-1.5">
            <Label htmlFor="appt-title">Titre</Label>
            <Input id="appt-title" placeholder="Intervention pare-brise..." {...form.register('title')} />
            {errors.title && <p className="text-xs text-destructive">{errors.title.message}</p>}
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <Label htmlFor="appt-desc">Description</Label>
            <Textarea
              id="appt-desc"
              rows={2}
              placeholder="Détails du rendez-vous..."
              {...form.register('description')}
            />
          </div>

          {/* Date + times */}
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="appt-date">Date</Label>
              <Input id="appt-date" type="date" {...form.register('date')} />
              {errors.date && <p className="text-xs text-destructive">{errors.date.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="appt-start">Début</Label>
              <Input id="appt-start" type="time" {...form.register('startTime')} />
              {errors.startTime && (
                <p className="text-xs text-destructive">{errors.startTime.message}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="appt-end">Fin</Label>
              <Input id="appt-end" type="time" {...form.register('endTime')} />
              {errors.endTime && (
                <p className="text-xs text-destructive">{errors.endTime.message}</p>
              )}
            </div>
          </div>

          {/* Type + assigned user */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Controller
                control={form.control}
                name="type"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="intervention">Intervention</SelectItem>
                      <SelectItem value="call">Appel</SelectItem>
                      <SelectItem value="meeting">Réunion</SelectItem>
                      <SelectItem value="other">Autre</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Conseiller</Label>
              <Controller
                control={form.control}
                name="assigned_user_id"
                render={({ field }) => (
                  // Radix reserve la chaine vide pour effacer la selection : une
                  // SelectItem de valeur '' fait lever le composant et emporte
                  // toute l'application. On passe donc par une valeur sentinelle,
                  // retraduite en null a la soumission.
                  <Select
                    value={field.value || SANS_CONSEILLER}
                    onValueChange={(v) => field.onChange(v === SANS_CONSEILLER ? '' : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Non assigné" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SANS_CONSEILLER}>Non assigné</SelectItem>
                      {profiles.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {profileName(p)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

          {ficheIntervention && form.watch('type') === 'intervention' && (
            <Controller
              control={form.control}
              name="at_workshop"
              render={({ field }) => (
                <div className="space-y-1 rounded-lg border border-border p-3">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="rdv-en-atelier"
                      checked={field.value}
                      onCheckedChange={(checked) => {
                        const atelier = checked === true;
                        field.onChange(atelier);
                        form.clearErrors('address');
                        if (atelier && adresseReprise) {
                          // Éviter qu’un RDV atelier pointe vers le domicile.
                          // Une adresse saisie manuellement n’est jamais effacée.
                          form.setValue('address', '');
                          setAdresseReprise(false);
                          setLieu(null);
                        } else if (!atelier && ficheIntervention) {
                          reprendreDuLead(ficheIntervention.id);
                        }
                      }}
                      aria-describedby="rdv-en-atelier-aide"
                    />
                    <Label htmlFor="rdv-en-atelier">RDV en atelier</Label>
                  </div>
                  <p id="rdv-en-atelier-aide" className="pl-6 text-xs text-muted-foreground">
                    Le repère violet apparaît sur le planning. Renseigne l’adresse de l’atelier ci-dessous.
                  </p>
                </div>
              )}
            />
          )}

          {/* Dans la fiche le rendez-vous appartient toujours à l’intervention ouverte. */}
          {!ficheIntervention && <>
          {/* Link to case / lead */}
          <div className="space-y-1.5">
            <Label>Associer à</Label>
            <Controller
              control={form.control}
              name="linkType"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Aucune association</SelectItem>
                    <SelectItem value="case">Un dossier</SelectItem>
                    <SelectItem value="lead">Un lead</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          {linkType === 'case' && (
            <div className="space-y-1.5">
              <Label>Dossier</Label>
              <Controller
                control={form.control}
                name="caseId"
                render={({ field }) => (
                  <Select value={field.value ?? ''} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Sélectionner un dossier" />
                    </SelectTrigger>
                    <SelectContent>
                      {(casesQuery.data ?? []).map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.case_number}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {casesQuery.isLoading && <Skeleton className="h-4 w-24" />}
            </div>
          )}

          {linkType === 'lead' && (
            <div className="space-y-1.5">
              <Label>Lead</Label>
              <Controller
                control={form.control}
                name="leadId"
                render={({ field }) => (
                  <Select
                    value={field.value ?? ''}
                    onValueChange={(v) => { field.onChange(v); reprendreDuLead(v); }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Sélectionner un lead" />
                    </SelectTrigger>
                    <SelectContent>
                      {(leadsQuery.data ?? []).map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {[l.first_name, l.last_name].filter(Boolean).join(' ') || 'Lead'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {leadsQuery.isLoading && <Skeleton className="h-4 w-24" />}
            </div>
          )}

          </>}

          {/* Adresse — placee apres l'association : choisir un lead la
              remplit, et on doit le voir se produire. */}
          <div className="space-y-1.5">
            <ChampAdresse
              id="appt-addr"
              erreur={errors.address?.message}
              label={rdvAtelier
                ? "Adresse de l’atelier"
                : "Adresse de l’intervention"}
              valeur={form.watch('address') ?? ''}
              onValeurChange={(v) => {
                form.setValue('address', v);
                form.clearErrors('address');
                // Une saisie libre ne correspond plus au point choisi : le
                // conserver placerait le rendez-vous à l'adresse précédente.
                setLieu(null);
                setAdresseReprise(false);
              }}
              onChoisir={(a) => {
                form.setValue(
                  'address',
                  [a.address, a.postal_code, a.city].filter(Boolean).join(' '),
                );
                form.clearErrors('address');
                setLieu(a);
                setAdresseReprise(false);
              }}
              placeholder="Numéro, rue, ville…"
            />
            {adresseReprise && (
              <p className="text-xs text-muted-foreground">
                Reprise de la fiche du lead — modifiable si l'intervention a
                lieu ailleurs.
              </p>
            )}
            {form.watch('address')?.trim() && lieu?.latitude == null && (
              <p className="text-xs text-due">
                Adresse non localisée : choisissez une suggestion pour que ce
                rendez-vous apparaisse sur la carte.
              </p>
            )}
            {lieu?.geo_precision === 'approximatif' && (
              <p className="text-xs text-muted-foreground">
                Position au centre de la commune, pas au numéro — aucun
                itinéraire ne sera proposé.
              </p>
            )}
          </div>

          {/* Disponibilité — n'empêche pas d'enregistrer. Deux rendez-vous
              simultanés peuvent être légitimes (un appel pendant qu'un
              collègue roule, deux poseurs le même matin) : c'est à la
              personne qui planifie de trancher, mais en le sachant. */}
          {conflits.length > 0 && (
            <div className="rounded-xl border border-due/30 bg-due-soft px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-sm font-medium text-due">
                <CircleAlert className="h-4 w-4 shrink-0" />
                {conflits.length === 1
                  ? 'Un rendez-vous occupe déjà ce créneau'
                  : `${conflits.length} rendez-vous occupent déjà ce créneau`}
              </p>
              <ul className="mt-1.5 space-y-1">
                {conflits.map((c) => (
                  <li key={c.id} className="text-xs text-due">
                    {formatTime(c.debut)}–{formatTime(c.fin)} · {c.titre}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11px] text-due/80">
                Vous pouvez enregistrer quand même si c'est voulu.
              </p>
            </div>
          )}

          {conflits.length === 0 && journee.length > 0 && (
            <div className="rounded-xl border border-border bg-muted/40 px-3 py-2.5">
              <p className="text-xs font-medium text-foreground">
                Déjà prévu ce jour-là
              </p>
              <ul className="mt-1 space-y-0.5">
                {journee.map((r) => (
                  <li key={r.id} className="text-xs text-muted-foreground">
                    {formatTime(r.debut)}–{formatTime(r.fin)} · {r.titre}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
              Annuler
            </Button>
            <Button type="submit" disabled={saving} className="gap-1.5">
              {saving ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground/30 border-t-primary-foreground" />
                  {editing ? 'Enregistrement...' : 'Création...'}
                </>
              ) : (
                <>
                  {editing ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {editing
                    ? conflits.length > 0
                      ? 'Enregistrer malgré le conflit'
                      : 'Enregistrer les modifications'
                    : conflits.length > 0
                      ? 'Créer malgré le conflit'
                      : 'Créer le rendez-vous'}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

