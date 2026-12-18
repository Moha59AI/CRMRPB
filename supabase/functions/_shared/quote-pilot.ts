export type QuoteLine = { designation: string; description: string; quantity: string; price: string; tax: string; unit: string };
export type QuoteDraft = { title: string; date: string; validUntil: string; lines: QuoteLine[] };
const clean = (x: unknown, max: number) => typeof x === 'string' ? x.trim().slice(0, max + 1) : '';
const scaled = (x: unknown) => {
  const s = clean(x, 12).replace(',', '.');
  return /^\d{1,7}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
};
const isoDate = (x: string) => /^20\d\d-\d\d-\d\d$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x;
export function checkQuote(value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('Brouillon incomplet.');
  const raw = value as Record<string, unknown>;
  const title = clean(raw.title, 130), date = clean(raw.date, 10), validUntil = clean(raw.validUntil, 10);
  if (!title || title.length > 130) throw new Error('Renseigne l’objet du devis (130 caractères maximum).');
  if (!isoDate(date) || !isoDate(validUntil) || validUntil < date) throw new Error('Vérifie les dates du devis.');
  if (!Array.isArray(raw.lines) || !raw.lines.length || raw.lines.length > 30) throw new Error('Le devis doit contenir de 1 à 30 lignes.');
  const lines: QuoteLine[] = [];
  let ht = 0, vat = 0;
  const onify = raw.lines.map((value, i) => {
    const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const line = {designation:clean(row.designation,150),description:clean(row.description,350),quantity:clean(row.quantity,12),price:clean(row.price,12),tax:clean(row.tax,5),unit:clean(row.unit,10)};
    const q = scaled(line.quantity), p = scaled(line.price), tax = scaled(line.tax);
    if (!line.designation || line.designation.length>150 || line.description.length>350 || !['u.','h'].includes(line.unit)
      || !(q>0 && q<=10000) || !(p>=0 && p<=1000000) || ![0,550,1000,2000].includes(tax)) {
      throw new Error('Vérifie le libellé, la quantité, le prix HT et la TVA de la ligne '+(i+1)+'.');
    }
    const lineHt = Math.round(q*p/100);
    ht += lineHt; vat += Math.round(lineHt*tax/10000);
    lines.push(line);
    return {type:line.unit==='h'?'service':'produit',designation:line.designation,description:line.description,quantite:q/100,prix_unitaire_ht:p/100,tva:tax/100,unite:line.unit,remise:0,remise_format:'pourcentage'};
  });
  return {draft:{title,date,validUntil,lines},totals:{ht,vat,ttc:ht+vat},onify:{objet:title,date_devis:date,date_validite:validUntil,lignes:onify}};
}
export function localQuoteDates(now = new Date()) {
  const date = new Intl.DateTimeFormat('fr-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const part=(type:string)=>date.find(x=>x.type===type)?.value;
  const day=part('year')+'-'+part('month')+'-'+part('day');
  return {date:day,validUntil:new Date(Date.parse(day)+30*86400000).toISOString().slice(0,10)};
}

export const euro = (c: number) => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(c/100);
