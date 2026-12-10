import type { WindscreenCase } from '@/types';

type DossierVehiculeOnify = Pick<WindscreenCase,
  | 'onify_vehicle_registration'
  | 'onify_vehicle_make'
  | 'onify_vehicle_model'
  | 'onify_vehicle_details'
  | 'onify_vehicle_synced_at'
  | 'onify_synced_at'
>;

interface ChampVehicule {
  label: string;
  valeur: string | null;
  large?: boolean;
  identifiant?: boolean;
}

function texte(valeur: string | null | undefined): string | null {
  return typeof valeur === 'string' ? valeur.trim() || null : null;
}

function plaqueNormalisee(valeur: string | null | undefined): string | null {
  return texte(valeur)?.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || null;
}

function kilometrage(valeur: string | null | undefined): string | null {
  const propre = texte(valeur);
  if (!propre) return null;
  const chiffre = propre.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(chiffre)) return propre;
  return `${Number(chiffre).toLocaleString('fr-FR')} km`;
}

function dateImmatriculation(valeur: string | null | undefined): string | null {
  const propre = texte(valeur);
  if (!propre) return null;
  const date = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(propre);
  return date ? `${date[3]}/${date[2]}/${date[1]}` : propre;
}

function ChampsVehicule({ champs }: { champs: ChampVehicule[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-3 text-xs">
      {champs.map(({ label, valeur, large, identifiant }) => (
        <div key={label} className={`min-w-0 ${large ? 'col-span-2' : ''}`}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className={`mt-0.5 font-medium text-foreground ${identifiant ? 'break-all font-mono' : 'break-words'}`}>
            {valeur ?? <span className="font-normal text-muted-foreground">Non renseigné</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function OnifyVehicleDetailsPanel({ dossier }: { dossier: DossierVehiculeOnify }) {
  const importes = dossier.onify_vehicle_details ?? {};
  const plaqueDossier = plaqueNormalisee(dossier.onify_vehicle_registration);
  const plaqueDetails = plaqueNormalisee(importes.registration);
  // Le dossier Glass peut changer de vehicule avant la projection technique.
  // Dans cet intervalle, ne jamais afficher le VIN de l'ancienne voiture.
  const autreVehicule = Boolean(plaqueDossier && plaqueDetails && plaqueDossier !== plaqueDetails);
  const details = autreVehicule ? {} : importes;
  const principaux: ChampVehicule[] = [
    { label: 'Immatriculation', valeur: texte(details.registration) ?? texte(dossier.onify_vehicle_registration), large: true },
    { label: 'Marque', valeur: texte(details.make) ?? texte(dossier.onify_vehicle_make) },
    { label: 'Modèle', valeur: texte(details.model) ?? texte(dossier.onify_vehicle_model) },
    { label: 'VIN / numéro de série', valeur: texte(details.vin), large: true, identifiant: true },
    { label: 'Année', valeur: texte(details.year) },
    { label: 'Kilométrage renseigné', valeur: kilometrage(details.mileage) },
  ];
  const techniques: ChampVehicule[] = [
    { label: 'Première mise en circulation', valeur: dateImmatriculation(details.first_registration), large: true },
    { label: 'Énergie', valeur: texte(details.fuel) },
    { label: 'Boîte de vitesses', valeur: texte(details.gearbox) },
    { label: 'Motorisation', valeur: texte(details.engine) },
    { label: 'Code moteur', valeur: texte(details.engine_code) },
    { label: 'Version / finition', valeur: texte(details.trim), large: true },
    { label: 'Puissance fiscale (CV)', valeur: texte(details.fiscal_power) },
    { label: 'Puissance (ch)', valeur: texte(details.power_hp) },
    { label: 'Portes', valeur: texte(details.doors) },
    { label: 'Carrosserie', valeur: texte(details.body) },
    { label: 'Couleur', valeur: texte(details.color) },
    { label: 'CNIT', valeur: texte(details.cnit), identifiant: true },
    { label: 'Type mine', valeur: texte(details.mine_type), identifiant: true },
  ].filter((champ) => champ.valeur !== null);
  const disponible = principaux.some((champ) => champ.valeur !== null) || techniques.length > 0;
  const dateImport = (autreVehicule ? null : texte(dossier.onify_vehicle_synced_at))
    ?? texte(dossier.onify_synced_at);
  const synchroniseLe = dateImport ? new Date(dateImport) : null;
  const dateSynchronisation = synchroniseLe && !Number.isNaN(synchroniseLe.getTime())
    ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(synchroniseLe)
    : null;

  return (
    <section aria-label="Véhicule Onify" className="mt-3 rounded-lg border border-primary/15 bg-card/70 p-3">
      <h3 className="mb-3 text-sm font-semibold text-foreground">Véhicule Onify</h3>
      {disponible ? (
        <>
          <ChampsVehicule champs={principaux} />
          {techniques.length > 0 && (
            <details className="mt-3 border-t border-border pt-3">
              <summary className="cursor-pointer text-xs font-medium text-primary">
                Détails techniques ({techniques.length})
              </summary>
              <div className="mt-3">
                <ChampsVehicule champs={techniques} />
              </div>
            </details>
          )}
        </>
      ) : (
        <p className="text-xs leading-relaxed text-muted-foreground">
          Aucune information véhicule transmise par Onify pour ce dossier.
        </p>
      )}
      <p className="mt-3 border-t border-border pt-2 text-[11px] leading-relaxed text-muted-foreground">
        Données importées d’Onify
        {dateSynchronisation && <> · Dernière synchronisation : <time dateTime={dateImport ?? undefined}>{dateSynchronisation}</time></>}
      </p>
    </section>
  );
}
