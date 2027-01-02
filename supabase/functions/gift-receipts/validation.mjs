export function clean(value, maxLength) {
  return typeof value === 'string' ? value.trim().replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,maxLength) : '';
}
export const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export const validToken = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export function receiptAnswer(input, expectedHash) {
  const invalid=()=>{throw new Error('Signature ou consentement invalide.');};
  if (!input || input.accept!==true || input.document_sha256!==expectedHash || !['sealed','open','unspecified'].includes(input.condition) ||
      typeof input.accessories!=='boolean' || typeof input.reservations!=='string' || input.reservations.length>500) invalid();
  const strokes=input.strokes;
  if(!Array.isArray(strokes)||!strokes.length||strokes.length>40) invalid();
  const points=[];
  for(const stroke of strokes){
    if(!Array.isArray(stroke)||!stroke.length) invalid();
    for(const point of stroke){
      if(!Array.isArray(point)||point.length!==2||!point.every(n=>Number.isInteger(n)&&n>=0&&n<=1000)) invalid();
      points.push(point);
      if(points.length>1100) invalid();
    }
  }
  if(!strokes.some(s=>s.length>=2)||points.length<3||!points.some(([x,y])=>Math.abs(x-points[0][0])+Math.abs(y-points[0][1])>=20)) invalid();
  return {condition:input.condition,accessories:input.accessories,reservations:clean(input.reservations,500),strokes,accept:true,document_sha256:expectedHash};
}
