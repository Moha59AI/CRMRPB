import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { franchiseValide, lireFranchise, type UniteFranchise } from './franchise';

interface FranchiseInputProps {
  id: string;
  amount: number | null;
  unit: UniteFranchise | null;
  disabled?: boolean;
  onChange: (amount: number | null, unit: UniteFranchise | null) => void;
}

/** The value and chosen unit are stored together; switching units does not
 * convert a euro value using an assumed invoice amount. */
export function FranchiseInput({ id, amount, unit, disabled, onChange }: FranchiseInputProps) {
  const [uniteVide, setUniteVide] = useState<UniteFranchise>(unit ?? 'euro');
  const [erreur, setErreur] = useState('');
  const unite = unit ?? uniteVide;

  function changerUnite(suivante: UniteFranchise) {
    if (suivante === unite) return;
    if (amount != null && !franchiseValide(amount, suivante)) {
      setErreur('Pour choisir %, saisissez d’abord un taux compris entre 0 et 100.');
      return;
    }
    setErreur('');
    setUniteVide(suivante);
    // Keep an unknown threshold null in the record. The local selection still
    // controls the next number the user types.
    if (amount != null) onChange(amount, suivante);
  }

  return <div className="min-w-0 space-y-1.5">
    <Label htmlFor={id}>Franchise</Label>
    <div className="grid max-w-xs grid-cols-[minmax(0,1fr)_5rem] gap-2">
      <Input id={id} type="number" inputMode="decimal" min={0} step="0.01"
        max={unite === 'percent' ? 100 : 99_999_999.99}
        value={amount ?? ''} disabled={disabled} className="min-w-0 rounded-lg tabular" placeholder="Non su"
        aria-invalid={!!erreur} aria-describedby={erreur ? `${id}-erreur` : undefined}
        onChange={(event) => {
          const valeur = lireFranchise(event.target.value, unite);
          if (valeur === undefined) {
            setErreur(unite === 'percent' ? 'Le taux doit être compris entre 0 et 100 %.' : 'Montant en euros invalide.');
            return;
          }
          setErreur('');
          setUniteVide(unite);
          onChange(valeur, valeur == null ? null : unite);
        }} />
      <select id={`${id}-unite`} aria-label="Unité de la franchise"
        className="h-11 min-w-0 rounded-lg border border-input bg-background px-2 text-base md:h-9 md:text-sm"
        value={unite} disabled={disabled}
        onChange={(event) => changerUnite(event.target.value === 'percent' ? 'percent' : 'euro')}>
        <option value="euro">€</option>
        <option value="percent">%</option>
      </select>
    </div>
    {erreur && <p id={`${id}-erreur`} role="alert" className="text-xs text-destructive">{erreur}</p>}
    {unite === 'percent' && <p className="text-xs text-muted-foreground">
      Le taux est enregistré en %. Aucun montant en euros sans base TTC confirmée.
    </p>}
  </div>;
}
