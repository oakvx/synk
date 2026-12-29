/**
 * Prenotazione WhatsApp di piu' trattamenti nello stesso appuntamento ("taglio e piega").
 * Un solo blocco in agenda con la stessa persona. Gli orari proposti e l'ultimo controllo
 * passano dalle stesse verifiche della prenotazione singola: apertura, abilitazioni,
 * PostgreSQL e Google Calendar. Appuntamento ed evento Google sono nella stessa transazione.
 */
import { DateTime } from 'luxon';
import { enqueueCalendarJob } from './calendar-outbox.js';
import { callUs, salonProfile } from './salon-profile.js';
import { findDateMismatch, parseUnifiedDate } from '../core/util/date-parser.js';
import { parseHHMM, parseTimeSmart } from '../core/util/date-time.js';
import { buildAvailabilityCompactMessage, filterSlotsByDaypart } from '../core/util/availability-format.js';
import { detectAppointmentIntent, wantsHuman } from '../core/util/customer-intents.js';

const ENTRY = /^(?:\/multi|prenotazione multipla|pi[uù] trattamenti)$/i;
const JOINED = /(?: e | ed |,|\+|&| con | più | piu | anche )/i;
const PRICE_QUESTION = /\b(?:quanto|prezz\w*|cost\w*|listino|dura(?:no|ta)?)\b/i;
function folded(s){return String(s||'').toLocaleLowerCase('it-IT').normalize('NFD').replace(/[\u0300-\u036f]/g,'');}
/** Only infer a bundle when two distinct full catalog labels (or synonyms) appear in the request. */
export function findMentionedServices(text,serviceNames,synonyms=new Map()){
 const source=folded(text);const matched=[];const occupied=[];
 const labels=[...serviceNames.map(name=>[name,name]),...synonyms].sort((a,b)=>b[0].length-a[0].length);
 for(const [text,name] of labels){
   const candidate=folded(text);
   if(candidate.length<3||matched.some(x=>x.name===name))continue;
   let offset=0;
   while((offset=source.indexOf(candidate,offset))!==-1){
     const end=offset+candidate.length;
     const boundaryLeft=offset===0 || !/[\p{L}\p{N}]/u.test(source[offset-1]);
     const boundaryRight=end===source.length || !/[\p{L}\p{N}]/u.test(source[end]);
     if(boundaryLeft&&boundaryRight&&!occupied.some(([a,b])=>offset<b&&end>a)){
       matched.push({name,offset});occupied.push([offset,end]);break;
     }
     offset=end;
   }
 }
 return matched.sort((a,b)=>a.offset-b.offset).map(x=>x.name);
}
async function mentionedBundle(db,text){
 if(!JOINED.test(` ${text} `)||PRICE_QUESTION.test(text))return [];
 try {
   const results=await db.query(`SELECT s.service_name,y.synonym FROM public.services s
     LEFT JOIN public.service_synonyms y USING(service_id) WHERE s.is_active=true ORDER BY s.service_name LIMIT 1000`);
   const names=[...new Set(results.rows.map(r=>r.service_name))];
   // Un sinonimo usato da due trattamenti non dice quale si vuole: non si indovina.
   const synonyms=new Map(),shared=new Set();
   for(const r of results.rows){
     const key=folded(r.synonym);
     if(!key)continue;
     if(synonyms.has(key)&&synonyms.get(key)!==r.service_name)shared.add(key);
     synonyms.set(key,r.service_name);
   }
   for(const key of shared)synonyms.delete(key);
   return findMentionedServices(text,names,synonyms);
 }catch{return []; /* Keep the ordinary conversation usable when catalog lookup fails. */}
}
const YES = /^\s*(?:s[iì]+|ok(?:ay)?|va\s*bene|confermo|conferma|certo|perfetto|esatto)(?![\p{L}])/iu;
const STOP = /^\s*(?:annulla|stop|esci|basta|niente|lascia\s+(?:stare|perdere))\b/i;
const MAX_AGE = 20*60*1000;
const MAX_DAYS = 120;
const truthy = v => v === true || v === 't' || v === '1' || v === 1;
const label = x => String(x||'').trim();
const isoDay = date => date.toFormat('yyyy-MM-dd');
const capital = text => text.charAt(0).toUpperCase()+text.slice(1);

export async function createMultiServicePlan(db,names){
  if(!Array.isArray(names)||names.length<2||names.length>6)throw new TypeError('invalid_services');
  const result=[];
  for(const raw of names){
    const name=label(raw);
    if(!name || name.length>100)throw new TypeError('invalid_services');
    const query=await db.query(`SELECT service_id,service_name,default_duration_min,buffer_after_min,base_price
      FROM public.services WHERE lower(service_name)=lower($1) AND is_active=true`,[name]);
    if(query.rows.length!==1)throw new TypeError('unknown_service: '+name);
    const s=query.rows[0];
    if(result.some(x=>x.id===Number(s.service_id)))throw new TypeError('duplicate_service');
    result.push({id:Number(s.service_id),name:s.service_name,baseDuration:Number(s.default_duration_min),
      buffer:Number(s.buffer_after_min||0),price:s.base_price===null?null:Number(s.base_price)});
  }
  return result;
}

export async function enabledProfessionals(db,services){
  const ids=services.map(s=>s.id);
  const result=await db.query(`SELECT p.professional_id,p.full_name,
    (SELECT pe.email FROM public.professional_emails pe WHERE pe.professional_id=p.professional_id
      ORDER BY pe.email LIMIT 1) AS email
    FROM public.professionals p JOIN public.professional_services ps ON ps.professional_id=p.professional_id
    WHERE p.is_active=true AND ps.service_id=ANY($1::bigint[])
    GROUP BY p.professional_id,p.full_name
    HAVING count(DISTINCT ps.service_id)=$2 ORDER BY p.full_name LIMIT 40`,[ids,ids.length]);
  return result.rows.filter(p=>p.email).map(p=>({...p,id:Number(p.professional_id)}));
}

export async function prepareMultiInterval(db,{services,professional,date}){
  const ids=services.map(s=>s.id);
  const result=await db.query(`SELECT service_id,duration_min FROM public.professional_service_durations
    WHERE professional_id=$1 AND service_id=ANY($2::bigint[])`,[professional.id,ids]);
  const overrides=new Map(result.rows.map(r=>[Number(r.service_id),Number(r.duration_min)]));
  const parts=services.map(s=>({...s,duration:overrides.get(s.id)||s.baseDuration}));
  if(parts.some(p=>p.duration<1||p.duration>480||p.buffer<0||p.buffer>180))throw new TypeError('duration_invalid');
  const minutes=parts.reduce((t,p)=>t+p.duration+p.buffer,0);
  if(minutes<1||minutes>960)throw new TypeError('duration_invalid');
  const end=date.plus({minutes});
  if(isoDay(end)!==isoDay(date))throw new TypeError('outside_hours');
  return {parts,start:date.toUTC().toISO(),end:end.toUTC().toISO(),minutes};
}

export async function verifyMultiAvailability(db,{professional,interval,date,calendar}){
  const day=isoDay(date),weekday=date.weekday;
  const [schedule,closures,off,absences,breaks,occupied]=await Promise.all([
    db.query('SELECT open_time,close_time,is_closed FROM public.salon_business_hours WHERE weekday=$1',[weekday]),
    db.query('SELECT 1 FROM public.salon_closed_dates WHERE day=$1::date LIMIT 1',[day]),
    db.query('SELECT 1 FROM public.professional_unavailable_weekdays WHERE professional_id=$1 AND weekday=$2 LIMIT 1',[professional.id,weekday]),
    db.query('SELECT 1 FROM public.professional_time_off WHERE professional_id=$1 AND start_day<=$2::date AND end_day>=$2::date LIMIT 1',[professional.id,day]),
    db.query('SELECT start_time,end_time FROM public.salon_lunch_breaks WHERE weekday=$1',[weekday]),
    db.query(`SELECT EXISTS(SELECT 1 FROM public.appointments WHERE professional_id=$1
      AND lower(status) NOT IN ('cancelled','canceled','annullato','completed','completato','done','no_show')
      AND tstzrange(start_time,end_time,'[)') && tstzrange($2::timestamptz,$3::timestamptz,'[)')) AS occupied`,
      [professional.id,interval.start,interval.end])
  ]);
  const h=schedule.rows[0];
  if(!h||truthy(h.is_closed)||closures.rowCount||off.rowCount||absences.rowCount||truthy(occupied.rows[0]?.occupied))return false;
  const start=date.toFormat('HH:mm'),end=date.plus({minutes:interval.minutes}).toFormat('HH:mm');
  if(start< String(h.open_time).slice(0,5)||end>String(h.close_time).slice(0,5))return false;
  if(breaks.rows.some(b=>start<String(b.end_time).slice(0,5)&&end>String(b.start_time).slice(0,5)))return false;
  try {
    // Calendar generale e calendario dell'operatrice possono contenere impegni
    // diversi: la prenotazione e' sicura solo se ENTRAMBI sono consultabili e liberi.
    const calendarIds=[...new Set([professional.email,process.env.CALENDAR_ID].filter(Boolean))];
    if (!calendarIds.length) return false;
    const response=await calendar.freebusy.query({requestBody:{timeMin:interval.start,timeMax:interval.end,
      items:calendarIds.map(id=>({id}))}});
    return calendarIds.every(id=>{
      const data=response.data?.calendars?.[id];
      return !!data && !data.errors?.length && Array.isArray(data.busy) && data.busy.length===0;
    });
  }catch{return false;}
}

export async function commitMultiBooking(db,{chatId,clientName,professional,interval}){
  if(!/^\d{5,20}@c\.us$/.test(chatId)||!clientName||clientName.length>80)throw new TypeError('invalid_client');
  const client=await db.connect();
  try{
    await client.query('BEGIN');
    const contact=await client.query(`SELECT client_id FROM public.client_contacts
      WHERE type='whatsapp_chat' AND value=$1 LIMIT 1 FOR UPDATE`,[chatId]);
    let clientId=contact.rows[0]?.client_id;
    if(!clientId){
      const row=await client.query('INSERT INTO public.clients(full_name) VALUES($1) RETURNING client_id',[clientName]);
      clientId=row.rows[0].client_id;
      await client.query(`INSERT INTO public.client_contacts(client_id,type,value)
        VALUES($1,'whatsapp_chat',$2)`,[clientId,chatId]);
      await client.query(`INSERT INTO public.client_contacts(client_id,type,value)
        VALUES($1,'phone',$2) ON CONFLICT DO NOTHING`,[clientId,chatId.split('@')[0]]);
    }
    // Revalidate authorizations inside the booking transaction, after any
    // intervening catalog or personnel edits made from the dashboard.
    const permissions=await client.query(`SELECT count(DISTINCT ps.service_id)::integer AS allowed
      FROM public.professional_services ps
      JOIN public.professionals p ON p.professional_id=ps.professional_id AND p.is_active=true
      JOIN public.services s ON s.service_id=ps.service_id AND s.is_active=true
      WHERE ps.professional_id=$1 AND ps.service_id=ANY($2::bigint[])`,
      [professional.id,interval.parts.map(s=>s.id)]);
    if(Number(permissions.rows[0]?.allowed)!==interval.parts.length)throw new TypeError('service_authorization_changed');
    const appt=await client.query(`INSERT INTO public.appointments
      (client_id,professional_id,service_id,start_time,end_time,status)
      VALUES($1,$2,$3,$4,$5,'confirmed') RETURNING appointment_id`,
      [clientId,professional.id,interval.parts[0].id,interval.start,interval.end]);
    const id=Number(appt.rows[0].appointment_id);
    for(let i=0;i<interval.parts.length;i++){
      const part=interval.parts[i];
      await client.query(`INSERT INTO public.appointment_services
        (appointment_id,service_id,duration_min,sort_order) VALUES($1,$2,$3,$4)`,
      [id,part.id,part.duration,i]);
    }
    const eventId='b'+id.toString(16).padStart(8,'0');
    const calendarId=professional.email||process.env.CALENDAR_ID;
    await client.query(`INSERT INTO public.appointment_calendar(appointment_id,provider,event_id,calendar_id)
      VALUES($1,'gcal',$2,$3)`,[id,eventId,calendarId]);
    await enqueueCalendarJob(client,{operation:'create',eventId,calendarId,payload:{appointmentId:id}});
    await client.query('COMMIT');
    return id;
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
  finally{client.release();}
}

/** Nome gia' noto per quel numero: a chi torna non si richiede ogni volta. */
export async function knownClientName(db,chatId){
  const result=await db.query(`SELECT c.full_name FROM public.client_contacts k JOIN public.clients c USING(client_id)
    WHERE k.type='whatsapp_chat' AND k.value=$1 LIMIT 1`,[chatId]);
  const name=label(result.rows[0]?.full_name);
  return name.split(/\s+/).length>=2?name:null;
}

/** `core`: getState, resetState, fetchSlots, refreshBookingsCache del nucleo conversazionale. */
export function createMultiBookingConversation({db,send,calendarClient,core,now=()=>Date.now()}){
  const sessions=new Map();
  const clear=id=>sessions.delete(id);
  const names=state=>state.services.map(s=>s.name).join(' + ');

  async function begin(chatId,services,text){
    const plan=await createMultiServicePlan(db,services);
    const professionals=await enabledProfessionals(db,plan);
    core.resetState(chatId);
    if(!professionals.length){
      await send(chatId,`Non c'è una persona sola che faccia ${plan.map(s=>s.name).join(' e ')} insieme. `+
        `Prenotali uno alla volta (scrivi *prenota*) oppure ${callUs()}.`);
      return true;
    }
    const named=professionals.find(p=>folded(text).split(/[^\p{L}]+/u).includes(folded(p.full_name).split(' ')[0]));
    const state={step:'day',updatedAt:now(),services:plan,professionals:named?[named]:professionals};
    sessions.set(chatId,state);
    return advance(chatId,state,text,{first:true});
  }

  /** Legge giorno, ora e fascia dal messaggio e chiede solo cio' che manca. */
  async function advance(chatId,state,text,{first=false}={}){
    const today=new Date(now());
    const clash=findDateMismatch(text,today);
    if(clash){
      const show=d=>DateTime.fromJSDate(d).setLocale('it').toFormat('cccc d LLLL');
      await send(chatId,`Il giorno e la data non coincidono: intendi ${show(clash.byDate)} o ${show(clash.byWeekday)}?`);
      return true;
    }
    const day=parseUnifiedDate(text,today);
    const time=parseTimeSmart(text)||parseHHMM(text);
    const part=/\b(mattina|mattino|pomeriggio|sera)\b/i.exec(text)?.[1]?.toLowerCase().replace('mattino','mattina');
    if(day){state.day=day;state.slots=null;}
    if(!state.day){
      state.step='day';state.time=time||state.time||null;state.part=part||null;
      await send(chatId,first?`${names(state)}, ottimo. Che giorno preferisci?`:'Che giorno preferisci? (es. "domani", "venerdì", "23 ottobre")');
      return true;
    }
    if(state.day.getTime()-now()>MAX_DAYS*864e5){
      state.day=null;await send(chatId,'Per ora prendo appuntamenti fino a quattro mesi da oggi. Che altro giorno preferisci?');return true;
    }
    if(!state.slots)state.slots=await freeSlots(state);
    const when=DateTime.fromJSDate(state.day).setLocale('it').toFormat('cccc d LLLL');
    if(!state.slots.length){
      state.day=null;state.slots=null;state.step='day';
      await send(chatId,`${capital(when)} non c'è un blocco libero abbastanza lungo per ${names(state)}. Che altro giorno preferisci?`);
      return true;
    }
    const wanted=time||state.time||null;state.time=null;
    const slot=wanted&&state.slots.find(s=>s.time===wanted);
    if(!slot){
      state.step='time';
      const inPart=filterSlotsByDaypart(state.slots,part||state.part);state.part=null;
      const lead=wanted?`Alle ${wanted} non c'è posto per ${names(state)}.\n\n`:'';
      await send(chatId,lead+buildAvailabilityCompactMessage(state.day,inPart.length?inPart:state.slots,{}));
      return true;
    }
    state.chosen=slot;
    state.name??=await knownClientName(db,chatId);
    if(!state.name){state.step='name';await send(chatId,'Mi scrivi *nome e cognome* per la prenotazione?');return true;}
    return recap(chatId,state);
  }

  /** Un orario per tutte le persone che sanno fare l'intero blocco. */
  async function freeSlots(state){
    const date=DateTime.fromJSDate(state.day).setZone('Europe/Rome').startOf('day').plus({hours:12});
    const byTime=new Map();
    for(const professional of state.professionals){
      const {minutes}=await prepareMultiInterval(db,{services:state.services,professional,date});
      const slots=await core.fetchSlots({service:null,day:state.day,duration:minutes,professional:professional.email,wantDetail:true});
      for(const {time} of slots)if(!byTime.has(time))byTime.set(time,professional);
    }
    return [...byTime].map(([time,professional])=>({time,professional})).sort((a,b)=>a.time.localeCompare(b.time));
  }
  const startOf=state=>{
    const [hour,minute]=state.chosen.time.split(':').map(Number);
    return DateTime.fromObject({year:state.day.getFullYear(),month:state.day.getMonth()+1,day:state.day.getDate(),hour,minute},{zone:'Europe/Rome'});
  };

  async function recap(chatId,state){
    const date=startOf(state);
    const interval=await prepareMultiInterval(db,{services:state.services,professional:state.chosen.professional,date});
    const total=state.services.every(s=>s.price!==null)?state.services.reduce((sum,s)=>sum+s.price,0):null;
    state.step='confirm';
    await send(chatId,['Riepilogo:',`*${names(state)}*${total?` • ${String(total).replace('.',',')}€`:''}`,
      `*${date.setLocale('it').toFormat('cccc d LLLL')} alle ${state.chosen.time}* con ${state.chosen.professional.full_name} (circa ${interval.minutes} min)`,
      `A nome di ${state.name}`,'','Confermi? Rispondi *sì*, oppure scrivi un altro giorno o orario.'].join('\n'));
    return true;
  }

  async function save(chatId,state){
    const date=startOf(state),professional=state.chosen.professional;
    const interval=await prepareMultiInterval(db,{services:state.services,professional,date});
    const taken=async()=>{state.slots=null;state.chosen=null;await send(chatId,"Mentre parlavamo quell'orario è stato preso.");return advance(chatId,state,'');};
    if(!await verifyMultiAvailability(db,{professional,interval,date,calendar:await calendarClient()}))return taken();
    try{await commitMultiBooking(db,{chatId,clientName:state.name,professional,interval});}
    catch(error){if(error?.code==='23P01')return taken();throw error;}
    clear(chatId);
    await core.refreshBookingsCache().catch(()=>{});
    const {address,notice}=salonProfile();
    await send(chatId,['Prenotazione confermata.',`*${capital(date.setLocale('it').toFormat('cccc d LLLL'))} alle ${state.chosen.time} - ${names(state)} con ${professional.full_name}*`,
      ...(address?[`Ci trovi in ${address}.`]:[]),...(notice?['',notice]:[]),'','Per spostarla o disdirla scrivimi quando vuoi.'].join('\n'));
    return true;
  }

  async function handle(chatId,input){
    const text=label(input);
    let state=sessions.get(chatId);
    if(state&&now()-state.updatedAt>MAX_AGE){clear(chatId);state=null;}
    if(state&&(wantsHuman(text)||['cancel','move'].includes(detectAppointmentIntent(text,{inFlow:true})))){clear(chatId);return false;}
    if(!state){
      const step=core.getState(chatId)?.step||'collect';
      if(!['collect','start','choose_service'].includes(step))return false;
      if(ENTRY.test(text)){
        sessions.set(chatId,{step:'services',updatedAt:now()});
        await send(chatId,'Quali trattamenti vuoi fare insieme? Scrivili separati da una virgola.');
        return true;
      }
      if(detectAppointmentIntent(text))return false;
      const bundle=await mentionedBundle(db,text);
      return bundle.length>=2?begin(chatId,bundle.slice(0,6),text):false;
    }
    if(STOP.test(text)){clear(chatId);await send(chatId,'Va bene, non ho prenotato nulla. Quando vuoi scrivi *prenota*.');return true;}
    state.updatedAt=now();
    if(state.step==='saving')return true;
    if(state.step==='services'){
      const chosen=await mentionedBundle(db,`${text},`);
      if(chosen.length<2){await send(chatId,'Mi servono almeno due trattamenti del listino, per esempio "taglio, piega". Se ne vuoi uno solo scrivi *annulla* e poi *prenota*.');return true;}
      return begin(chatId,chosen.slice(0,6),text);
    }
    if(state.step==='name'){
      if(text.split(/\s+/).length<2||text.length>80||/[\r\n\d]/.test(text)){await send(chatId,'Mi servono *nome e cognome*, per esempio "Maria Rossi".');return true;}
      state.name=text.replace(/^(?:mi chiamo|sono)\s+/i,'');
      return recap(chatId,state);
    }
    if(state.step==='confirm'){
      const changes=parseUnifiedDate(text,new Date(now()))||parseTimeSmart(text)||parseHHMM(text);
      if(changes)return advance(chatId,state,text);
      if(!YES.test(text)){await send(chatId,'Rispondi *sì* per confermare, scrivi un altro giorno o orario, oppure *annulla*.');return true;}
      state.step='saving';
      try{return await save(chatId,state);}
      catch(error){state.step='confirm';throw error;}
    }
    return advance(chatId,state,text);
  }
  return {handle,cancel:clear};
}
