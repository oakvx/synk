/**
 * Avvisi su WhatsApp a chi lavora qui, ognuno per il suo ruolo. Chi riceve cosa lo decide la vista
 * team_news nel database, la stessa che riempie "Novità" sul telefono: qui si scrive e si manda.
 */
import crypto from 'node:crypto';
import { describeWhen } from '../core/util/appointment-messages.js';
import { withinSendingHours } from '../core/util/reminder-windows.js';

const SETTLE_SECONDS = 15; // si aspetta un attimo: chi segna tre cose di fila manda un messaggio solo
const MAX_AGE_HOURS = 14; // copre la notte; quello che e' piu' vecchio resta nelle novita' del telefono
const MAX_LINES = 10;
const CODE_MINUTES = 10, CODE_ATTEMPTS = 5, CODE_SENDS = 3;
const FRESH = new Set(['created', 'confirmed']);

const refuse = (status, code) => Object.assign(new Error(code), { status, code });
const secret = () => {
  const value = process.env.ADMIN_TOKEN;
  if (typeof value !== 'string' || value.length < 32) throw refuse(503, 'team_code_unavailable');
  return value;
};
const codeHash = (memberId, phone, code) => crypto.createHmac('sha256', secret()).update(`${memberId}:${phone}:${code}`).digest('hex');

/** Piu' modifiche allo stesso appuntamento diventano una riga sola: conta com'e' andata a finire. */
export function condenseNews(events) {
  const byAppointment = new Map(), result = [];
  for (const event of events) {
    if (!event.appointment_id || event.kind === 'calendar_problem') { result.push(event); continue; }
    const known = byAppointment.get(event.appointment_id);
    if (!known) { const entry = { ...event }; byAppointment.set(event.appointment_id, entry); result.push(entry); continue; }
    const first = known.kind;
    Object.assign(known, event, {
      kind: FRESH.has(first) && ['moved', 'changed', 'confirmed'].includes(event.kind) ? 'created' : event.kind,
      previous_start_time: known.previous_start_time || event.previous_start_time,
      previous_professional_id: known.previous_professional_id || event.previous_professional_id,
    });
    if (FRESH.has(first) && ['cancelled', 'declined'].includes(event.kind)) result.splice(result.indexOf(known), 1);
  }
  return result;
}

/** Una riga per novita'. `reader`: { role, professional_id } */
export function newsLine(event, reader, now = new Date()) {
  const when = `*${describeWhen(event.start_time, now)}*`;
  const mine = String(event.professional_id) === String(reader.professional_id);
  const who = [event.client_name || 'Cliente', event.service_names].filter(Boolean).join(', ') + (mine || !event.professional_name ? '' : `, con ${event.professional_name}`);
  switch (event.kind) {
    case 'created': case 'confirmed': return `Nuovo: ${when}, ${who}`;
    case 'requested': return `Da confermare: ${when}, ${who}`;
    case 'moved': {
      if (event.previous_professional_id && mine) return `Passa a te: ${when}, ${who}`;
      if (String(event.previous_professional_id) === String(reader.professional_id) && reader.professional_id) return `Non è più tuo: *${describeWhen(event.previous_start_time || event.start_time, now)}*, ${who}`;
      return `Spostato: ${who}, ${event.previous_start_time ? `da ${describeWhen(event.previous_start_time, now)} a ` : ''}${when}`;
    }
    case 'changed': return `Cambiato: ${when}, ${who}`;
    case 'cancelled': return `Disdetto: ${when}, ${who}`;
    case 'person_wanted': return `Vuole parlare con una persona: ${event.chat_name || `+${String(event.chat_id || '').replace(/\D/g, '')}`}`;
    case 'calendar_problem': return 'Google Calendar non ha preso una modifica: guarda Impostazioni dal computer';
    default: return '';
  }
}

export function teamMessage(events, reader, now = new Date()) {
  const lines = [...new Set(condenseNews(events).map(event => newsLine(event, reader, now)).filter(Boolean))];
  if (!lines.length) return '';
  if (lines.length === 1) return `synk · ${lines[0]}`;
  const more = lines.length - MAX_LINES;
  return ['synk · Novità in agenda', ...lines.slice(0, MAX_LINES).map(line => `• ${line}`), ...(more > 0 ? [`E ${more === 1 ? 'un’altra' : `altre ${more}`}: guarda dal telefono.`] : [])].join('\n');
}

const NEWS = `SELECT n.event_id,n.kind,n.source,n.happened_at,n.appointment_id,COALESCE(a.professional_id,n.professional_id) AS professional_id,n.previous_professional_id,
    COALESCE(a.start_time,n.start_time) AS start_time,n.previous_start_time,n.chat_id,c.full_name AS client_name,p.full_name AS professional_name,
    (SELECT string_agg(s.service_name,' + ' ORDER BY x.sort_order,x.service_id) FROM public.appointment_services x
      JOIN public.services s USING(service_id) WHERE x.appointment_id=n.appointment_id) AS service_names,
    (SELECT k2.full_name FROM public.client_contacts k JOIN public.clients k2 USING(client_id)
      WHERE k.type='whatsapp_chat' AND k.value=n.chat_id LIMIT 1) AS chat_name
  FROM public.team_news n LEFT JOIN public.appointments a USING(appointment_id) LEFT JOIN public.clients c USING(client_id)
    LEFT JOIN public.professionals p ON p.professional_id=COALESCE(a.professional_id,n.professional_id)
  WHERE n.reader_id=$1 AND n.event_id>$2 AND n.happened_at<=$3 ORDER BY n.event_id LIMIT 200`;

/**
 * Un giro di avvisi. Il segnalibro avanza prima dell'invio: se il computer si spegne a meta' si perde
 * un avviso, ma non lo si manda mai due volte. Torna indietro solo se WhatsApp non l'ha nemmeno preso.
 */
export async function sendTeamNotices({ db, send, now = new Date(), logger = () => {} }) {
  if (!withinSendingHours(now)) return { sent: 0 };
  const { rows: readers } = await db.query(`SELECT m.member_id,m.role,m.professional_id,m.whatsapp,m.notified_event_id
    FROM public.team_members m LEFT JOIN public.professionals p USING(professional_id)
    WHERE m.is_active AND m.notify AND m.whatsapp IS NOT NULL AND COALESCE(p.is_active,true)
      AND EXISTS(SELECT 1 FROM public.agenda_events e WHERE e.event_id>m.notified_event_id) ORDER BY m.member_id`);
  let sent = 0;
  for (const reader of readers) {
    const { rows: events } = await db.query(NEWS, [reader.member_id, reader.notified_event_id, new Date(now.getTime() - SETTLE_SECONDS * 1000)]);
    if (!events.length) continue;
    const bookmark = events.at(-1).event_id;
    const claimed = await db.query(`UPDATE public.team_members SET notified_event_id=$2 WHERE member_id=$1 AND notified_event_id=$3 AND notify`,
      [reader.member_id, bookmark, reader.notified_event_id]);
    if (!claimed.rowCount) continue;
    const text = teamMessage(events.filter(event => now - new Date(event.happened_at) < MAX_AGE_HOURS * 3_600_000), reader, now);
    if (!text) continue;
    try { await send(`${reader.whatsapp}@c.us`, text); sent++; }
    catch (error) {
      logger('warn', 'team_notice_failed', { code: error?.code || 'unknown' });
      if (error?.outcome !== 'unknown') await db.query('UPDATE public.team_members SET notified_event_id=$2 WHERE member_id=$1 AND notified_event_id=$3',
        [reader.member_id, reader.notified_event_id, bookmark]);
    }
  }
  return { sent };
}

/** Prima di mandare nomi di clienti a un numero si controlla che sia di chi lo ha scritto. */
export async function sendTeamCode(db, { memberId, phone, ownNumber = null } = {}, send) {
  if (!Number.isSafeInteger(memberId) || memberId < 1 || !/^\d{8,15}$/.test(String(phone))) throw refuse(400, 'invalid_phone');
  if (ownNumber && String(ownNumber) === String(phone)) throw refuse(409, 'team_phone_is_bot');
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const saved = await db.query(`UPDATE public.team_members SET check_whatsapp=$2,check_hash=$3,check_attempts=0,
      check_sent=CASE WHEN check_expires_at>now() THEN check_sent+1 ELSE 1 END,check_expires_at=now()+$4*interval '1 minute'
    WHERE member_id=$1 AND is_active AND (check_expires_at IS NULL OR check_expires_at<=now() OR check_sent<$5) RETURNING member_id`,
  [memberId, phone, codeHash(memberId, phone, code), CODE_MINUTES, CODE_SENDS]);
  if (!saved.rowCount) throw refuse(429, 'team_code_wait');
  await send(`${phone}@c.us`, `Il codice per ricevere qui gli avvisi di synk è *${code}*. Vale ${CODE_MINUTES} minuti.\n\nSe non l'hai chiesto tu, lascia perdere questo messaggio.`);
  return { ok: true, minutes: CODE_MINUTES };
}

export async function confirmTeamCode(db, { memberId, code } = {}) {
  if (!Number.isSafeInteger(memberId) || memberId < 1 || !/^\d{6}$/.test(String(code))) throw refuse(422, 'team_code_wrong');
  const { rows: [pending] } = await db.query(`UPDATE public.team_members SET check_attempts=check_attempts+1
    WHERE member_id=$1 AND is_active AND check_expires_at>now() AND check_attempts<$2 RETURNING check_whatsapp,check_hash`, [memberId, CODE_ATTEMPTS]);
  if (!pending?.check_whatsapp) throw refuse(410, 'team_code_expired');
  const given = Buffer.from(codeHash(memberId, pending.check_whatsapp, code)), expected = Buffer.from(String(pending.check_hash));
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) throw refuse(422, 'team_code_wrong');
  // Si parte da adesso: accendere gli avvisi non deve rovesciare addosso la settimana passata.
  await db.query(`UPDATE public.team_members SET whatsapp=check_whatsapp,notify=true,check_whatsapp=NULL,check_hash=NULL,check_expires_at=NULL,check_sent=0,
    notified_event_id=(SELECT COALESCE(max(event_id),0) FROM public.agenda_events),updated_at=now() WHERE member_id=$1`, [memberId]);
  return { ok: true };
}

/** Il registro serve a capire chi ha spostato cosa, non a tenere un archivio delle persone. */
export async function pruneAgendaEvents(db, days = 180) {
  if (!Number.isInteger(days) || days < 30 || days > 730) throw new TypeError('invalid_retention_days');
  const result = await db.query(`DELETE FROM public.agenda_events WHERE event_id IN (
    SELECT event_id FROM public.agenda_events WHERE happened_at<now()-($1 * interval '1 day') ORDER BY event_id LIMIT 5000)`, [days]);
  await db.query('DELETE FROM public.team_devices WHERE expires_at<now()');
  await db.query('DELETE FROM public.team_pairings WHERE expires_at<now()');
  return { deleted: result.rowCount };
}
