import { useId, type ReactNode } from 'react';
import { MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { lienItineraire } from '@/services/adresse-service';
import { LIBELLE_VITRAGE } from '@/features/leads/lead-shared';
import { LeadAddressFields, type ValeurAdresseLead } from '@/features/leads/lead-address-fields';
import { ChampAssureur } from '@/features/leads/champ-assureur';
import { OffreDossier } from '@/features/offres/offre-dossier';
import { useCatalogueOffres } from '@/features/offres/offres-service';
import { trouverModele } from '@/features/offres/bareme';
import { GiftGuideDialog } from './gift-guide-dialog';
import { OnifyVehicleDetails } from './onify-vehicle-details';
import type { GlassType, Lead, WindscreenCase } from '@/types';

interface LeadOverviewSummaryProps {
  lead: Lead;
  onifyCase?: WindscreenCase | null;
  onUpdate: (updates: Partial<Lead>) => void;
  disabled?: boolean;
  rendezVous?: ReactNode;
}

const adresseClient = (lead: Lead): ValeurAdresseLead => ({
  address: lead.address, postal_code: lead.postal_code, city: lead.city,
  citycode: lead.citycode, latitude: lead.latitude, longitude: lead.longitude, geo_precision: lead.geo_precision,
});

export function LeadOverviewSummary({ lead, onifyCase, onUpdate, disabled, rendezVous }: LeadOverviewSummaryProps) {
  const champs = { lead, onUpdate, disabled };
  const manquantsClient = [lead.last_name, lead.first_name, lead.email, lead.address, lead.phone].filter(v => !v?.trim()).length;
  const manquantsVehicule = [lead.vehicle_model, lead.insurance].filter(v => !v?.trim()).length;
  return <section aria-label="Saisie de la fiche lead" className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(17rem,2fr)]">
    <div className="min-w-0 space-y-4">
      <BlocSaisie numero={1} titre="Coordonnées du client" manquants={manquantsClient}>
        <ContactEditor {...champs} />
      </BlocSaisie>
      <BlocSaisie numero={2} titre="Véhicule et assurance" manquants={manquantsVehicule}>
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <ModeleEditor {...champs} />
          <ChampAssureur id={`resume-${lead.id}-assurance`} valeur={lead.insurance}
            onChange={(value) => onUpdate({ insurance: value })} desactive={disabled} />
        </div>
        <details className="mt-3 border-t border-border pt-3">
          <summary className="cursor-pointer text-sm font-medium text-primary">Détails du vitrage et de la franchise</summary>
          <div className="mt-3 space-y-4">
            <VehiculeEditor {...champs} onifyCase={onifyCase} />
            <FranchiseEditor {...champs} />
          </div>
        </details>
      </BlocSaisie>
      <p className="px-1 text-xs text-muted-foreground">Les champs de saisie restent modifiables. Une seule sauvegarde pour la fiche : « Enregistrer ».</p>
    </div>
    <aside className="min-w-0 space-y-4" aria-label="Offre et rendez-vous">
      <OffreDossier lead={lead} disabled={disabled} complement={<OffreAnnonceeEditor {...champs} />} />
      {rendezVous}
    </aside>
  </section>;
}

function BlocSaisie({ numero, titre, manquants, children }: { numero: number; titre: string; manquants: number; children: ReactNode }) {
  return <section className="min-w-0 rounded-xl border border-border bg-card p-3 sm:p-4">
    <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
      <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-lg bg-primary/10 text-xs text-primary">{numero}</span>
      {titre}
      {manquants > 0 && <span className="ml-auto rounded-full bg-due-soft px-2 py-1 text-[10px] font-medium text-due">{manquants} à compléter</span>}
    </h2>
    {children}
  </section>;
}

function ContactEditor({ lead, onUpdate, disabled }: LeadOverviewSummaryProps) {
  return <div className="grid items-start gap-3 sm:grid-cols-2">
    <ChampResume id={`resume-${lead.id}-nom`} label="Nom" value={lead.last_name ?? ''}
      autoComplete="family-name" disabled={disabled} onChange={(value) => onUpdate({ last_name: value })} />
    <ChampResume id={`resume-${lead.id}-prenom`} label="Prénom" value={lead.first_name ?? ''}
      autoComplete="given-name" disabled={disabled} onChange={(value) => onUpdate({ first_name: value })} />
    <ChampResume id={`resume-${lead.id}-email`} label="E-mail" value={lead.email ?? ''}
      type="email" autoComplete="email" disabled={disabled} onChange={(value) => onUpdate({ email: value })} />
    <LeadAddressFields idPrefix={`resume-${lead.id}-principale`} value={adresseClient(lead)}
      onUpdate={onUpdate} disabled={disabled} compact />
    <ChampResume id={`resume-${lead.id}-telephone`} label="Numéro de téléphone" value={lead.phone ?? ''}
      type="tel" autoComplete="tel" disabled={disabled} onChange={(value) => onUpdate({ phone: value })} />
    <div className="sm:col-span-2"><AdresseInterventionEditor lead={lead} onUpdate={onUpdate} disabled={disabled} /></div>
  </div>;
}

function ModeleEditor({ lead, onUpdate, disabled }: LeadOverviewSummaryProps) {
  const id = useId();
  const { data } = useCatalogueOffres(lead.workspace_id);
  const modeles = data?.modeles ?? [];
  const modele = trouverModele(modeles, lead.vehicle_make ?? '', lead.vehicle_model ?? '');
  const cle = (marque: string, nom: string) => JSON.stringify([marque, nom]);
  const saisieLibre = (libelle: string) => <div className="grid gap-2 sm:grid-cols-2">
    <ChampResume id={`resume-${lead.id}-marque`} label="Marque" value={lead.vehicle_make ?? ''}
      disabled={disabled} onChange={(value) => onUpdate({ vehicle_make: value })} />
    <ChampResume id={`resume-${lead.id}-modele`} label={libelle} value={lead.vehicle_model ?? ''}
      disabled={disabled} onChange={(value) => onUpdate({ vehicle_model: value })} />
  </div>;
  if (!modeles.length) return saisieLibre('Modèle du véhicule');
  const modeleActuel = [lead.vehicle_make, lead.vehicle_model].filter(Boolean).join(' ');
  return <div className="space-y-1.5">
    <Label htmlFor={id}>Modèle du véhicule</Label>
    <select id={id} disabled={disabled} value={modele ? cle(modele.marque, modele.modele) : ''}
      className="h-10 w-full rounded-lg border border-input bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onChange={(e) => {
        const choix = modeles.find((m) => cle(m.marque, m.modele) === e.target.value);
        if (choix) onUpdate({ vehicle_make: choix.marque, vehicle_model: choix.modele });
      }}>
      <option value="" disabled>{modeleActuel || 'Choisir la marque et le modèle'}</option>
      {modeles.map((m) => <option key={cle(m.marque, m.modele)} value={cle(m.marque, m.modele)}>{m.marque} {m.modele}</option>)}
    </select>
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-muted-foreground">Saisir marque ou modèle manuellement</summary>
      <div className="mt-2">{saisieLibre('Modèle saisi')}</div>
    </details>
  </div>;
}

function VehiculeEditor({ lead, onifyCase, onUpdate, disabled }: LeadOverviewSummaryProps) {
  return <div className="grid gap-3 sm:grid-cols-2">
    <ChampResume id={`resume-${lead.id}-immatriculation`} label="Immatriculation"
      value={lead.vehicle_registration ?? ''} disabled={disabled} uppercase
      onChange={(value) => onUpdate({ vehicle_registration: value.toUpperCase() })} />
    <div className="space-y-1.5">
      <Label htmlFor={`resume-${lead.id}-vitrage`}>Vitrage</Label>
      <Select value={lead.glass_type ?? ''} disabled={disabled} onValueChange={(value) => onUpdate({ glass_type: value as GlassType })}>
        <SelectTrigger id={`resume-${lead.id}-vitrage`} className="rounded-lg"><SelectValue placeholder="À qualifier" /></SelectTrigger>
        <SelectContent>
          {(Object.keys(LIBELLE_VITRAGE) as GlassType[]).map((type) => <SelectItem key={type} value={type}>{LIBELLE_VITRAGE[type]}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
    <div className="space-y-1.5">
      <Label htmlFor={`resume-${lead.id}-adas`}>Caméra ADAS</Label>
      <Select value={lead.has_adas_camera == null ? '' : lead.has_adas_camera ? 'oui' : 'non'}
        disabled={disabled} onValueChange={(value) => onUpdate({ has_adas_camera: value === 'oui' })}>
        <SelectTrigger id={`resume-${lead.id}-adas`} className="rounded-lg"><SelectValue placeholder="À vérifier" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="oui">Oui, caméra présente</SelectItem><SelectItem value="non">Non</SelectItem>
        </SelectContent>
      </Select>
    </div>
    {onifyCase && <div className="sm:col-span-2">
      <OnifyVehicleDetails dossier={onifyCase} registration={lead.vehicle_registration} />
    </div>}
  </div>;
}

function AdresseInterventionEditor({ lead, onUpdate, disabled }: LeadOverviewSummaryProps) {
  // L'adresse du client reste toujours éditable au-dessus, indépendamment de celle de l'intervention.
  const aUneAutreAdresse = [lead.intervention_address, lead.intervention_postal_code, lead.intervention_city]
    .some((value) => Boolean(value?.trim()));
  const adresse: ValeurAdresseLead = {
    address: lead.intervention_address, postal_code: lead.intervention_postal_code, city: lead.intervention_city,
    citycode: lead.intervention_citycode, latitude: lead.intervention_latitude,
    longitude: lead.intervention_longitude, geo_precision: lead.intervention_geo_precision,
  };
  const liens = lienItineraire(aUneAutreAdresse ? adresse : adresseClient(lead));
  const mettreAJour = (updates: Partial<ValeurAdresseLead>) => {
    const leadUpdates: Partial<Lead> = {};
    if ('address' in updates) leadUpdates.intervention_address = updates.address ?? null;
    if ('postal_code' in updates) leadUpdates.intervention_postal_code = updates.postal_code ?? null;
    if ('city' in updates) leadUpdates.intervention_city = updates.city ?? null;
    if ('citycode' in updates) leadUpdates.intervention_citycode = updates.citycode ?? null;
    if ('latitude' in updates) leadUpdates.intervention_latitude = updates.latitude ?? null;
    if ('longitude' in updates) leadUpdates.intervention_longitude = updates.longitude ?? null;
    if ('geo_precision' in updates) leadUpdates.intervention_geo_precision = updates.geo_precision ?? null;
    onUpdate(leadUpdates);
  };
  return <details className="border-t border-border pt-2.5">
    <summary className="cursor-pointer text-sm font-medium text-primary">
      {aUneAutreAdresse ? 'Adresse d’intervention différente' : 'Adresse d’intervention, si différente'}
    </summary>
    <div className="mt-3 space-y-3">
      <LeadAddressFields idPrefix={`resume-${lead.id}-intervention`} value={adresse}
        onUpdate={mettreAJour} disabled={disabled} />
      {aUneAutreAdresse && <Button type="button" size="sm" variant="outline" disabled={disabled}
        onClick={() => mettreAJour({
          address: null, postal_code: null, city: null, citycode: null, latitude: null, longitude: null, geo_precision: null,
        })}>Utiliser l’adresse du client à la place</Button>}
      {liens && <a href={liens} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
        <MapPin className="size-3.5" aria-hidden /> Ouvrir l’itinéraire
      </a>}
    </div>
  </details>;
}

function FranchiseEditor({ lead, onUpdate, disabled }: LeadOverviewSummaryProps) {
  return <div className="space-y-1.5">
    <Label htmlFor={`resume-${lead.id}-franchise`}>Reste à charge</Label>
    <div className="relative max-w-xs">
      <Input id={`resume-${lead.id}-franchise`} type="number" inputMode="decimal" min={0} step="0.01"
        value={lead.franchise_amount ?? ''} disabled={disabled} className="rounded-lg pr-7 tabular" placeholder="Non su"
        onChange={(event) => {
          const value = event.target.value;
          onUpdate({ franchise_amount: value === '' ? null : Number(value),
            franchise_type: value === '' ? null : (lead.franchise_type ?? 'euro') });
        }} />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
        {lead.franchise_type === 'percent' ? '%' : '€'}
      </span>
    </div>
  </div>;
}

function OffreAnnonceeEditor({ lead, onUpdate, disabled }: LeadOverviewSummaryProps) {
  const catalogue = useCatalogueOffres(lead.workspace_id);
  return <div className="border-t border-border/70 pt-2.5">
    <ChampResume id={`resume-${lead.id}-offre`} label="Cadeau / offre annoncé au client"
      value={lead.offer ?? ''} disabled={disabled} onChange={(value) => onUpdate({ offer: value })} />
    {catalogue.isSuccess && !catalogue.data.bareme && (
      <GiftGuideDialog key={lead.id} lead={lead} disabled={disabled} onChoose={(offer) => onUpdate({ offer })} />
    )}
  </div>;
}

interface ChampResumeProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  type?: 'text' | 'tel' | 'email';
  uppercase?: boolean;
  autoComplete?: string;
}

function ChampResume({ id, label, value, onChange, disabled, type = 'text', uppercase, autoComplete }: ChampResumeProps) {
  return <div className="space-y-1.5">
    <Label htmlFor={id}>{label}</Label>
    <Input id={id} type={type} value={value} disabled={disabled} autoComplete={autoComplete}
      className={cn('rounded-lg', uppercase && 'uppercase')} onChange={(event) => onChange(event.target.value)} />
  </div>;
}
