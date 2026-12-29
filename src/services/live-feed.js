/**
 * Cosa e' successo dall'ultima lettura: messaggi, prenotazioni nuove, agenda cambiata.
 * La dashboard lo chiede ogni pochi secondi, quindi sono tre letture su indice e niente altro.
 * Il segnaposto e' "messaggio.appuntamento.revisione"; senza segnaposto si parte da adesso.
 */
const CURSOR = /^(\d{1,18})\.(\d{1,18})\.(\d{1,18})$/;

export async function readLiveFeed(db, after = '') {
  const match = CURSOR.exec(String(after));
  if (after && !match) throw new TypeError('invalid_cursor');
  const { rows: [head] } = await db.query(`SELECT
    (SELECT COALESCE(max(message_id),0) FROM public.chat_messages)::text AS message,
    (SELECT COALESCE(max(appointment_id),0) FROM public.appointments)::text AS appointment,
    (SELECT COALESCE(floor(extract(epoch FROM max(updated_at))*1000),0) FROM public.appointments)::bigint::text AS revision`);
  const cursor = `${head.message}.${head.appointment}.${head.revision}`;
  if (!match) return { cursor, changed: false, messages: [], bookings: [] };
  const [, message, appointment, revision] = match;
  const [messages, bookings] = await Promise.all([
    message === head.message ? { rows: [] } : db.query(`SELECT * FROM (
        SELECT m.message_id,m.chat_id,m.direction,m.body,m.created_at,(SELECT c.full_name FROM public.client_contacts k JOIN public.clients c USING(client_id)
          WHERE k.type='whatsapp_chat' AND k.value=m.chat_id LIMIT 1) AS client_name
        FROM public.chat_messages m WHERE m.message_id>$1 AND m.message_id<=$2 ORDER BY m.message_id DESC LIMIT 12) recent ORDER BY message_id`, [message, head.message]),
    appointment === head.appointment ? { rows: [] } : db.query(`SELECT a.appointment_id,a.start_time,a.end_time,a.status,a.created_at,c.full_name AS client_name,p.full_name AS professional_name,
        (SELECT string_agg(s.service_name,' + ' ORDER BY x.sort_order,x.service_id) FROM public.appointment_services x JOIN public.services s USING(service_id) WHERE x.appointment_id=a.appointment_id) AS service_names
        FROM public.appointments a JOIN public.clients c USING(client_id) LEFT JOIN public.professionals p USING(professional_id)
        WHERE a.appointment_id>$1 AND a.appointment_id<=$2 ORDER BY a.appointment_id LIMIT 12`, [appointment, head.appointment]),
  ]);
  return { cursor, changed: revision !== head.revision || appointment !== head.appointment,
    messages: messages.rows.map(row => ({ id: Number(row.message_id), chatId: row.chat_id, clientName: row.client_name || null, direction: row.direction, body: String(row.body).slice(0, 280), at: row.created_at })),
    bookings: bookings.rows.map(row => ({ id: Number(row.appointment_id), clientName: row.client_name, professionalName: row.professional_name, serviceNames: row.service_names || '',
      startTime: row.start_time, endTime: row.end_time, status: row.status, at: row.created_at })) };
}
