const fields = ['first_name','last_name','phone','email','address','postal_code','city','intervention_address','intervention_postal_code','intervention_city','vehicle_registration','onify_reference'];

/** Build a bounded PostgREST or filter. Only controlled syntax can reach the grammar;
 * user punctuation outside names, addresses, email and phone is treated as spacing. */
export function leadSearchFilter(input: string): string | null {
  const cleaned = input.trim().slice(0,120).replace(/[^\p{L}\p{N}\s@.+\-']/gu, ' ').replace(/\s+/g,' ').trim();
  if (!cleaned) return null;
  const pattern = (field: string, value: string) => `${field}.ilike."%${value}%"`;
  const clauses = fields.map(field => pattern(field, cleaned));
  const parts = cleaned.split(' ');
  // Handle first/last name in either order, including multi-part surnames.
  for (let i=1;i<Math.min(parts.length,8);i++) {
    const a=parts.slice(0,i).join(' '), b=parts.slice(i).join(' ');
    clauses.push(`and(${pattern('first_name',a)},${pattern('last_name',b)})`, `and(${pattern('first_name',b)},${pattern('last_name',a)})`);
  }
  if (/^[+\d\s.-]+$/.test(cleaned)) {
    const digits = cleaned.replace(/\D/g,'');
    const national = digits.length===10 && digits.startsWith('0') ? digits.slice(1)
      : digits.length===11 && digits.startsWith('33') ? digits.slice(2)
      : digits.length===13 && digits.startsWith('0033') ? digits.slice(4) : null;
    if (national) clauses.push(pattern('phone',national.split('').join('%')));
  }
  const plate=cleaned.replace(/[\s-]/g,'').toUpperCase();
  if (/^[A-Z]{2}\d{3}[A-Z]{2}$/.test(plate)) {
    clauses.push(pattern('vehicle_registration',`${plate.slice(0,2)}%${plate.slice(2,5)}%${plate.slice(5)}`));
  }
  return [...new Set(clauses)].join(',');
}
