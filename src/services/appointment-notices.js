/**
 * Messaggi WhatsApp che partono da un gesto in dashboard: richiesta accettata o rifiutata,
 * appuntamento spostato o disdetto. Il testo nasce qui, dai dati salvati: la dashboard manda solo l'id.
 */
import { describeWhen } from '../core/util/appointment-messages.js';
import { salonProfile } from './salon-profile.js';

const CANCELLED = new Set(['cancelled', 'canceled', 'annullato']);
/** ogni avviso vale solo se l'appuntamento e' davvero in quello stato */
const KINDS = {
  accepted: row => row.status === 'confirmed',
  moved: row => row.status === 'confirmed' || row.status === 'pending',
  declined: row => CANCELLED.has(row.status),
  cancelled: row => CANCELLED.has(row.status),
};
const refuse = (status, code) => Object.assign(new Error(code), { status, code });

/** Con l'approvazione accesa una prenotazione da WhatsApp tiene il posto, ma resta da confermare. */
export const needsApproval = (env = process.env) => env.BOOKING_APPROVAL === '1';

/** Fine di una prenotazione su WhatsApp. `line` e' gia' "Mercoledi 10 marzo alle 16:00 - Piega con Marta". */
export function bookedMessage(line) {
  const { address, notice } = salonProfile();
  if (needsApproval()) return ['Richiesta segnata, il posto è tuo finché non ti rispondiamo.', `*${line}*`, '', 'Ti scrivo qui appena è confermata.'].join('\n');
  return ['Prenotazione confermata.', `*${line}*`, ...(address ? [`Ci trovi in ${address}.`] : []), ...(notice ? ['', notice] : []),
    '', 'Per spostarla o disdirla scrivimi quando vuoi.'].join('\n');
}

export function noticeText(kind, row, now = new Date()) {
  const { address, notice } = salonProfile();
  const hello = `Ciao ${String(row.client_name || '').trim().split(/\s+/)[0]}`.trim();
  const what = `*${describeWhen(row.start_time, now)}* per ${row.service_names || 'il tuo appuntamento'}${row.professional_name ? ` con ${row.professional_name}` : ''}`;
  const place = [...(address ? [`Ci trovi in ${address}.`] : []), ...(notice ? ['', notice] : [])];
  if (kind === 'accepted') return [`${hello}, è confermato: ti aspettiamo ${what}.`, ...place, '', 'Per spostare o disdire scrivimi quando vuoi.'].join('\n');
  if (kind === 'moved') return [`${hello}, il tuo appuntamento è stato spostato: ora è ${what}.`, '', 'Se non ti va bene scrivimi qui.'].join('\n');
  if (kind === 'declined') return [`${hello}, purtroppo non riusciamo a tenere l'appuntamento di ${what}.`, '', 'Scrivimi un altro giorno o un altro orario e lo cerchiamo insieme.'].join('\n');
  return [`${hello}, l'appuntamento di ${what} è stato disdetto.`, '', 'Per prenderne un altro scrivimi quando vuoi.'].join('\n');
}

/** Restituisce { chatId, text } oppure lancia un errore con .status e .code */
export async function buildNotice(db, { id, kind } = {}, now = new Date()) {
  if (!Number.isSafeInteger(id) || id < 1 || !Object.hasOwn(KINDS, kind)) throw refuse(400, 'invalid_notice');
  const { rows: [row] } = await db.query(`SELECT a.status,a.start_time,c.full_name AS client_name,p.full_name AS professional_name,
      (SELECT string_agg(s.service_name,' + ' ORDER BY x.sort_order,x.service_id) FROM public.appointment_services x
        JOIN public.services s USING(service_id) WHERE x.appointment_id=a.appointment_id) AS service_names,
      (SELECT value FROM public.client_contacts k WHERE k.client_id=a.client_id AND k.type IN ('whatsapp_chat','phone')
        ORDER BY (k.type='whatsapp_chat') DESC,value LIMIT 1) AS contact
    FROM public.appointments a JOIN public.clients c USING(client_id) LEFT JOIN public.professionals p USING(professional_id)
    WHERE a.appointment_id=$1`, [id]);
  if (!row) throw refuse(404, 'appointment_not_found');
  if (!KINDS[kind](row)) throw refuse(409, 'appointment_changed_reload');
  const digits = String(row.contact || '').replace(/@c\.us$/i, '').replace(/\D/g, '');
  if (!/^\d{5,20}$/.test(digits)) throw refuse(422, 'client_without_phone');
  return { chatId: `${digits}@c.us`, text: noticeText(kind, row, now) };
}
