const invalid = () => { throw new Error('Données de déclaration invalides.'); };
export const uuid = (id) => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
export function clean(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, maxLength);
}
export function normalizedPhone(value) {
  const digits = typeof value === 'string' ? value.replace(/\D/g, '') : '';
  return /^(0|33|0033)[1-9]\d{8}$/.test(digits) ? digits.slice(-9) : null;
}
export function sameClient(a, b) {
  if (a.contact_id && a.contact_id === b.contact_id) return true;
  const name = (x) => [x.first_name, x.last_name].map(v=>clean(v,140).toLocaleLowerCase('fr').replace(/\s+/g,' ')).join(' ').trim();
  return Boolean(normalizedPhone(a.phone) && normalizedPhone(a.phone) === normalizedPhone(b.phone) && name(a) && name(a) === name(b));
}
export function answersFor(entries, cases, latestDate) {
  if (!Array.isArray(entries) || entries.length !== cases.length || entries.length < 1 || entries.length > 2) invalid();
  return cases.map(({id}) => {
    const matches = entries.filter(x => x && x.id === id);
    if (matches.length !== 1) invalid();
    const input = matches[0];
    const place = clean(input.place, 160);
    const date = input.date;
    const time = input.time;
    const strokes = input.strokes;
    if (!place || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '1900-01-01' || date > latestDate ||
        typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
        input.accept !== true || !Array.isArray(strokes) || !strokes.length || strokes.length > 40) invalid();
    const d = new Date(date + 'T12:00:00Z');
    if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== date) invalid();
    const points = [];
    for (const stroke of strokes) {
      if (!Array.isArray(stroke) || !stroke.length) invalid();
      for (const point of stroke) {
        if (!Array.isArray(point) || point.length !== 2 || !point.every(n => Number.isInteger(n) && n >= 0 && n <= 1000)) invalid();
        points.push(point);
        if (points.length > 1100) invalid();
      }
    }
    if (!strokes.some(s=>s.length >= 2) || points.length < 3 || !points.some(([x,y])=>Math.abs(x-points[0][0])+Math.abs(y-points[0][1]) >= 20)) invalid();
    return { id, place, date, time, strokes };
  });
}
