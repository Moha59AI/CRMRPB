const gateway = 'https://public-apigateway.onoffapp.net/api/v1/';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export function contactPhone(value) {
  let n = String(value ?? '').trim().replace(/[ .()\/-]/g,'');
  if (/^0[1-9]\d{8}$/.test(n)) n = '+33' + n.slice(1);
  else if (/^33[1-9]\d{8}$/.test(n)) n = '+' + n;
  else if (/^\+330[1-9]\d{8}$/.test(n)) n = '+33' + n.slice(4);
  else if (n.startsWith('00')) n = '+' + n.slice(2);
  return /^\+[1-9]\d{6,14}$/.test(n) && (!n.startsWith('+33') || /^\+33[1-9]\d{8}$/.test(n)) ? n : null;
}

function exactContact(contact, phone) {
  if (!contact || typeof contact.id !== 'string' || !Array.isArray(contact.phoneNumbers)) throw new Error('Invalid contact');
  return contact.phoneNumbers.some(n => contactPhone(n.phoneNumber) === phone);
}

export function contactApi(key, fetcher = fetch, pause = wait) {
  if (!/^[\x21-\x7e]{8,2048}$/.test(key)) throw new Error('Invalid key');
  const headers = { 'X-API-KEY':key, Accept:'application/json' };
  const options = () => ({ redirect:'error', signal:AbortSignal.timeout(8000),headers });
  async function get(path) {
    await pause(550);
    const response=await fetcher(new URL(gateway+path),{...options(),method:'GET'});
    if (!response.ok) throw new Error('Onoff unavailable');
    return response.json();
  }
  async function verifyLine(line) {
    if (!/^33[1-9]\d{8}$/.test(line)) throw new Error('Invalid line');
    const number=await get('numbers/'+line);
    const member=number?.userIdRef;
    if (contactPhone(number?.id)!=='+'+line || typeof member!=='string' || !member.trim()
      || member.length>255 || number.active===false || number.disabled===true
      || (number.expirationDate && !(Date.parse(number.expirationDate)>Date.now())))
      throw new Error('Line unavailable');
    return member;
  }
  async function resolve(line,expectedEmail=null) {
    const member=await verifyLine(line);
    const details=await get('members/'+encodeURIComponent(member));
    if (details?.id!==member || details.active===false || details.disabled===true
      || (expectedEmail&&String(details.email??'').trim().toLowerCase()!==expectedEmail))
      throw new Error('Member unavailable');
    return {member, name:[details.firstName,details.lastName].filter(v=>typeof v==='string'&&v.trim()).join(' ')};
  }
  async function verify(line,expectedEmail=null) { return (await resolve(line,expectedEmail)).member; }
  async function lookup(member, phone) {
    // Search all common formats, normalize each returned number exactly.
    // Never create after an incomplete page or an unverified member response.
    const queries = [...new Set([phone,phone.slice(1),'00'+phone.slice(1),...(phone.startsWith('+33') ? ['0'+phone.slice(3)] : [])])];
    for (const search of queries) {
      let offset = '';
      const offsets = new Set();
      do {
        await pause(550);
        const url = new URL(gateway+'contacts');
        url.search = new URLSearchParams({memberIdRef:member,search,limit:'50',...(offset?{offset}:{})}).toString();
        const response = await fetcher(url,{...options(),method:'GET'});
        if (!response.ok) throw new Error('Lookup unavailable');
        const data = await response.json();
        if (String(data.memberIdRef ?? '') !== member || !Array.isArray(data.contacts)) throw new Error('Invalid lookup');
        if (data.contacts.some(c=>exactContact(c,phone))) return true;
        offset = data.nextOffset == null ? '' : String(data.nextOffset);
        if (offset && (offsets.has(offset)||offsets.size>=9)) throw new Error('Incomplete lookup');
        offsets.add(offset);
      } while(offset);
    }
    return false;
  }
  // Read-only inventory for the configured owner. Do not return contact names,
  // numbers, emails or raw provider payloads. A truncated preview is explicit.
  async function inventory(member) {
    const ids=new Set(), phones=new Set(), offsets=new Set();
    const start=Date.now();
    let offset='',complete=false;
    do {
      await pause(550);
      const url=new URL(gateway+'contacts');
      url.search=new URLSearchParams({memberIdRef:member,limit:'50',...(offset?{offset}:{})}).toString();
      const response=await fetcher(url,{...options(),method:'GET'});
      if (!response.ok) throw new Error('Lookup unavailable');
      const data=await response.json();
      if (String(data.memberIdRef??'')!==member||!Array.isArray(data.contacts))throw new Error('Invalid lookup');
      for(const c of data.contacts){
        if(!c||typeof c.id!=='string'||!Array.isArray(c.phoneNumbers))throw new Error('Invalid contact');
        ids.add(c.id);
        for(const n of c.phoneNumbers){const p=contactPhone(n.phoneNumber);if(p)phones.add(p);}
      }
      offset=data.nextOffset==null?'':String(data.nextOffset);
      if(!offset){complete=true;break;}
      if(offsets.has(offset))throw new Error('Incomplete preview');
      offsets.add(offset);
    }while(offsets.size<60&&Date.now()-start<45000);
    return {contactsCount:ids.size,phones,complete};
  }
  async function preview(line) {
    const {member,name}=await resolve(line);
    const {contactsCount,phones,complete}=await inventory(member);
    if(await verify(line)!==member)throw new Error('Member changed');
    return {memberIdRef:member,memberName:name,contactsCount,uniquePhones:phones.size,complete};
  }
  async function previewTargets(emails,preferredLine) {
    if(!Array.isArray(emails)||emails.length<1||emails.length>2
      || emails.some(e=>typeof e!=='string'||e.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))
      throw new Error('Invalid recipients');
    const requested=[...new Set(emails.map(e=>e.trim().toLowerCase()))];
    const matches=new Map(requested.map(e=>[e,[]]));
    const offsets=new Set();
    let offset='';
    do{
      const data=await get('members?'+new URLSearchParams({limit:'100',...(offset?{offset}:{})}));
      if(!Array.isArray(data.members))throw new Error('Invalid members');
      for(const m of data.members){
        const email=String(m?.email??'').trim().toLowerCase();
        if(matches.has(email)&&typeof m.id==='string'&&m.id.trim())matches.get(email).push(m.id);
      }
      offset=data.nextOffset==null?'':String(data.nextOffset);
      if(offset&&(offsets.has(offset)||offsets.size>=9))throw new Error('Incomplete members');
      offsets.add(offset);
    }while(offset);
    const results=[];
    for(const email of requested){
      const ids=[...new Set(matches.get(email))];
      if(ids.length!==1){results.push({email,state:ids.length?'ambiguous':'missing'});continue;}
      const member=ids[0], lines=new Set(), numberOffsets=new Set();
      let numberOffset='';
      do{
        const data=await get('numbers?'+new URLSearchParams({status:'used',memberId:member,limit:'100',...(numberOffset?{offset:numberOffset}:{})}));
        if(!Array.isArray(data.numbers))throw new Error('Invalid numbers');
        for(const n of data.numbers){
          const line=contactPhone(n?.phoneNumber)?.slice(1);
          if(line&&/^33[1-9]\d{8}$/.test(line))lines.add(line);
        }
        numberOffset=data.nextOffset==null?'':String(data.nextOffset);
        if(numberOffset&&(numberOffsets.has(numberOffset)||numberOffsets.size>=9))throw new Error('Incomplete numbers');
        numberOffsets.add(numberOffset);
      }while(numberOffset);
      const valid=[];
      for(const line of lines){
        try{const detail=await resolve(line,email);if(detail.member===member)valid.push({line,name:detail.name});}catch{}
      }
      const chosen=valid.length===1?valid[0]:valid.find(v=>v.line===preferredLine);
      if(!chosen){results.push({email,memberIdRef:member,state:valid.length?'ambiguous':'unavailable'});continue;}
      const inv=await inventory(member);
      if(await verify(chosen.line,email)!==member)throw new Error('Member changed');
      results.push({email,memberIdRef:member,memberName:chosen.name,line:chosen.line,
        contactsCount:inv.contactsCount,uniquePhones:inv.phones.size,complete:inv.complete,state:inv.complete?'ready':'incomplete'});
    }
    return results;
  }
  async function create(member, phone, firstName, lastName) {
    await pause(550);
    // Minimal contact payload. No CRM notes, tags, email, history or message.
    try {
      const response = await fetcher(new URL(gateway+'contacts'),{
        ...options(),method:'POST',headers:{...headers,'Content-Type':'application/json'},
        body:JSON.stringify({memberIdRef:member,...(firstName?{firstName}:{}),...(lastName?{lastName}:{}),
          phoneNumbers:[{type:/^\+33[67]/.test(phone)?'mobile':'other',phoneNumber:phone}]}),
      });
      if ([400,401,403,429].includes(response.status)) return 'rejected';
      if (response.status !== 201) return 'uncertain';
      const data = await response.json();
      return String(data.memberIdRef??'')===member && exactContact(data,phone)?'created':'uncertain';
    } catch { return 'uncertain'; }
  }
  return {verify,verifyLine,lookup,create,preview,inventory,previewTargets};
}

export async function processContact(job, io, fetcher = fetch, pause = wait, cache = new Map()) {
  const finish = (result,error=null,member=null,phone=null,release=false,resolution=null)=>io.finish(job,result,error,member,phone,release,resolution);
  if (!job.active) return finish('skipped');
  const phone=contactPhone(job.phone), first=typeof job.firstName==='string'?job.firstName.trim():'', last=typeof job.lastName==='string'?job.lastName.trim():'';
  // Newly created records may be completed later. Re-read the live lead, never
  // substitute an invented name. After 24h route unusable entries for review.
  if (!phone || (!first&&!last)) return finish(job.ageSeconds>=86400?'review':'pending','missing_identity');
  if(typeof job.targetMember!=='string'||!job.targetMember.trim()||typeof job.targetEmail!=='string'||!job.targetEmail.includes('@'))
    return finish('pending','unavailable');
  let api,member,snapshot;
  const cacheKey=job.installation+'|'+job.targetMember+'|'+job.line;
  try {
    const key=await io.key(job.installation);
    if (!key) return finish('pending','unavailable');
    api=contactApi(key,fetcher,pause);
    if(job.origin==='history'){
      snapshot=cache.get(cacheKey);
      if(snapshot){
        member=await api.verifyLine(job.line);
        if(member!==snapshot.member||member!==job.targetMember){cache.delete(cacheKey);return finish('pending','unavailable');}
      } else {
        member=await api.verify(job.line,job.targetEmail);
        if(member!==job.targetMember)return finish('pending','unavailable');
        const inventory=await api.inventory(member);
        // Never use a partial snapshot to infer absence; an unsuccessful
        // inventory is retried rather than creating anything blind.
        if(!inventory.complete)return finish('pending','lookup');
        if(await api.verifyLine(job.line)!==member||member!==job.targetMember)return finish('pending','unavailable');
        snapshot={member,phones:inventory.phones};
        cache.set(cacheKey,snapshot);
      }
    } else {
      member=await api.verify(job.line,job.targetEmail);
        if(member!==job.targetMember)return finish('pending','unavailable');
    }
    const exists=snapshot ? snapshot.phones.has(phone) : await api.lookup(member,phone);
    if(exists)return finish('done',null,member,phone,false,'existing');
  } catch {cache.delete(cacheKey);return finish('pending','lookup');}
  // Re-resolve the line immediately before each POST. The verified member
  // can change on reassignment; never use a stale cached target.
  try {
    if(await api.verifyLine(job.line)!==member||member!==job.targetMember){cache.delete(cacheKey);return finish('pending','unavailable');}
  } catch {cache.delete(cacheKey);return finish('pending','unavailable');}
  if(!await io.reserve(job,member,phone)){
    // A previous POST may have succeeded despite a timeout. Targeted lookup
    // can reconcile it, but a second POST is never permitted.
    try{
      if(await api.lookup(member,phone)){
        snapshot?.phones.add(phone);
        return finish('done',null,member,phone,false,'existing');
      }
    }catch{}
    return finish(job.ageSeconds>=86400?'review':'pending','uncertain',member,phone);
  }
  const outcome=await api.create(member,phone,first,last);
  if(outcome==='created'){
    snapshot?.phones.add(phone);
    return finish('done',null,member,phone,false,'created');
  }
  if(outcome==='rejected')return finish('pending','unavailable',member,phone,true);
  return finish('pending','uncertain',member,phone);
}
