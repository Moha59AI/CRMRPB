import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Gift } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';
import { centimes, lireGuide, calculerBudgetCadeau, type GiftGuide, type GiftVariant } from './gift-guide';
import type { Lead } from '@/types';

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0 });
const produits = ['iPhone 14', 'Trottinette électrique', 'PS5'];
const afficher = (c: number) => euros.format(c / 100);
const normaliser = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function GiftGuideDialog({ lead, disabled, onChoose }: {
  lead: Lead; disabled?: boolean; onChoose: (offer: string) => void;
}) {
  const { profile } = useAuth();
  const [open, setOpen] = useState(false);
  const autorise = !!profile && ['admin', 'manager', 'advisor'].includes(profile.role);
  const guide = useQuery({
    queryKey: ['aide-cadeau', lead.workspace_id, profile?.id],
    enabled: autorise && open,
    queryFn: async () => {
      const { data, error } = await supabase.from('lead_gift_guides').select('rules,variants')
        .eq('workspace_id', lead.workspace_id).maybeSingle();
      if (error) throw new Error('Impossible de charger le barème de cet espace.');
      return data ? lireGuide(data) : null;
    },
  });
  if (!autorise) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={disabled} className="mt-2 gap-2">
          <Gift className="h-4 w-4" /> Aide au choix du cadeau
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Quel cadeau proposer ?</DialogTitle>
          <DialogDescription>{[lead.vehicle_make, lead.vehicle_model].filter(Boolean).join(' ') || 'Véhicule à préciser'}</DialogDescription>
        </DialogHeader>
        {guide.isLoading && <p role="status">Chargement du barème…</p>}
        {guide.isError && <div role="alert" className="space-y-2 text-sm"><p>{guide.error.message}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void guide.refetch()}>Réessayer</Button></div>}
        {guide.isSuccess && !guide.data && <p className="text-sm">Le barème cadeaux reste à configurer pour cet espace.</p>}
        {open && guide.isSuccess && guide.data && (
          <ChoixCadeau key={lead.id} lead={lead} guide={guide.data} disabled={disabled}
            onChoose={(offer) => { onChoose(offer); setOpen(false); }} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function RepereModele({ variante, guide }: { variante: GiftVariant; guide: GiftGuide }) {
  if (variante.encaisseTtc === null || variante.achatHt === null) return null;
  const ttc = Math.round(variante.encaisseTtc * 100);
  const resultat = calculerBudgetCadeau(guide.rules, {
    facture: ttc, assurance: ttc, franchise: 0, achat: Math.round(variante.achatHt * 100),
  });
  return <div className="rounded-md bg-muted px-3 py-2 text-sm">
    <p className="font-medium">{'offre' in resultat ? `Cadeau indicatif : ${afficher(resultat.offre)}` : 'Offre à valider avec le responsable'}</p>
    <p className="text-xs text-muted-foreground">Simulation pour une facture de {euros.format(variante.encaisseTtc)} TTC intégralement prise en charge, sans franchise, au prix d’achat moyen du vitrage. Confirmez les montants du dossier ci-dessous.</p>
  </div>;
}

function ChoixCadeau({ lead, guide, disabled, onChoose }: {
  lead: Lead; guide: GiftGuide; disabled?: boolean; onChoose: (offer: string) => void;
}) {
  const id = useId();
  const modele = lead.vehicle_model?.trim() || '';
  const marque = lead.vehicle_make?.trim() || '';
  const initial = normaliser(modele).startsWith(normaliser(marque)) ? modele : [marque, modele].filter(Boolean).join(' ');
  const [recherche, setRecherche] = useState(initial);
  const [variante, setVariante] = useState<GiftVariant | null>(null);
  const [achat, setAchat] = useState('');
  const mots = normaliser(recherche).split(/[^a-z0-9]+/).filter(Boolean);
  const resultats = guide.variants.filter(v => mots.every(mot => normaliser(v.libelle).includes(mot)));
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor={id}>Modèle, génération et options</Label>
        <Input id={id} type="search" value={recherche} placeholder="Ex. Clio 4, capteur de pluie"
          onChange={event => { setRecherche(event.target.value); if (variante) setAchat(''); setVariante(null); }} />
        {variante ? <p className="text-xs text-muted-foreground">
          {variante.dossiersPayes} dossier(s) payé(s)
          {variante.achatHt !== null && <> · Achat moyen {euros.format(variante.achatHt)} HT</>}
          {variante.encaisseTtc !== null && <> · Encaissé moyen {euros.format(variante.encaisseTtc)} TTC</>}
        </p> : mots.length > 0 && (
          resultats.length > 0 ? <ul aria-label="Versions du vitrage" className="max-h-28 overflow-y-auto rounded-md border">
            {resultats.map(v => <li key={v.libelle}><button type="button" className="w-full px-3 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted"
              onClick={() => { setRecherche(v.libelle); setVariante(v); setAchat(''); }}>{v.libelle}</button></li>)}
          </ul> : <p className="text-xs text-muted-foreground">Aucun vitrage correspondant. Vous pouvez chiffrer avec les montants du dossier.</p>
        )}
      </div>
      {variante && <RepereModele variante={variante} guide={guide} />}
      <Chiffrage lead={lead} guide={guide} variante={variante} achat={achat} setAchat={setAchat} disabled={disabled} onChoose={onChoose} />
    </div>
  );
}

function Montant({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return <div className="space-y-1"><Label htmlFor={id}>{label}</Label>
    <Input id={id} inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} placeholder="0,00" />
  </div>;
}

function Chiffrage({ lead, guide, variante, achat, setAchat, disabled, onChoose }: {
  lead: Lead; guide: GiftGuide; variante: GiftVariant | null; achat: string; setAchat: (v: string) => void; disabled?: boolean; onChoose: (offer: string) => void;
}) {
  const [facture, setFacture] = useState('');
  const [assurance, setAssurance] = useState('');
  const [franchiseSaisie, setFranchise] = useState<string | null>(null);
  const [produit, setProduit] = useState('Virement');
  const [coutProduit, setCoutProduit] = useState('');
  const id = useId();
  const ttc = centimes(facture);
  let franchiseInitiale = '';
  if (lead.franchise_amount != null && lead.franchise_type === 'euro') {
    franchiseInitiale = String(lead.franchise_amount);
  } else if (lead.franchise_type === 'percent' && lead.franchise_amount != null && ttc !== null) {
    franchiseInitiale = String(Math.round(ttc * lead.franchise_amount / 100) / 100);
  }
  const franchise = franchiseSaisie ?? franchiseInitiale;
  const retenue = centimes(franchise);
  const resultat = calculerBudgetCadeau(guide.rules, {
    facture: ttc, assurance: centimes(assurance), achat: centimes(achat), franchise: retenue,
  });
  const enEspeces = produit === 'Virement';
  const cout = centimes(coutProduit);
  let offre: string | null = null;
  let message: string;
  let reste: number | null = null;
  if ('message' in resultat) {
    message = resultat.message;
  } else if (enEspeces && resultat.franchise > resultat.offre) {
    message = 'À valider avec le responsable. La franchise dépasse le cadeau du barème.';
  } else if (enEspeces) {
    const deduction = resultat.franchise;
    const net = resultat.offre - deduction;
    message = 'Virement net au client : ' + afficher(net);
    offre = deduction > 0
      ? 'Virement de ' + afficher(net) + ' net (offre ' + afficher(resultat.offre) + ', franchise ' + afficher(deduction) + ' déduite)'
      : 'Virement de ' + afficher(net);
    reste = resultat.reste;
  } else if (cout === null || cout <= 0) {
    message = 'Confirmez votre coût pour ce cadeau. Budget du dossier : ' + afficher(resultat.offre) + '.';
  } else if (cout > resultat.offre) {
    message = 'À valider avec le responsable. Ce cadeau dépasse le budget de ' + afficher(resultat.offre) + '.';
  } else {
    offre = produit + (resultat.franchise > 0 ? ' (franchise de ' + afficher(resultat.franchise) + ' à régler)' : '');
    message = offre;
    reste = resultat.reste + resultat.offre - cout;
  }

  return <div className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <Montant label="Facture totale TTC (€)" value={facture} onChange={setFacture} />
      <Montant label="Franchise en euros (€)" value={franchise} onChange={setFranchise} />
      <Montant label="Accord assurance après franchise TTC (€)" value={assurance} onChange={setAssurance} />
      <div><Montant label="Prix fournisseur du vitrage HT (€)" value={achat} onChange={setAchat} />
        {variante?.achatHt != null && <button type="button" className="mt-1 text-xs font-medium text-primary underline"
          onClick={() => setAchat(String(variante.achatHt))}>Confirmer un prix de {euros.format(variante.achatHt)} HT</button>}
      </div>
    </div>
    <div className="space-y-1"><Label htmlFor={id}>Cadeau envisagé</Label>
      <select id={id} value={produit} onChange={e => { setProduit(e.target.value); setCoutProduit(''); }}
        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
        {['Virement', ...produits].map(p => <option key={p}>{p}</option>)}
      </select>
    </div>
    {!enEspeces && <Montant label="Coût du cadeau pour l’entreprise (€)" value={coutProduit} onChange={setCoutProduit} />}
    <div aria-live="polite" className="space-y-1 rounded-lg bg-muted px-3 py-2 text-sm">
      <p className="font-semibold">{message}</p>
      {reste !== null && <p>Reste après vitrage et cadeau : {afficher(reste)}. Hors pose, déplacement et publicité.</p>}
    </div>
    {lead.offer && <p className="text-xs text-muted-foreground">Offre actuelle : {lead.offer}</p>}
    <Button type="button" disabled={!offre || disabled} onClick={() => { if (offre) onChoose(offre); }}>
      {lead.offer ? 'Remplacer l’offre dans le brouillon' : 'Ajouter à la fiche'}
    </Button>
  </div>;
}
