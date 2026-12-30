/** I numeri del mese per la pagina «Numeri». Solo totali: niente nomi di clienti, niente confronti fra chi lavora. */
import { DateTime } from 'luxon';

const ZONE = 'Europe/Rome';
const FILL_WEEKS = 8; // un mese ha solo quattro martedi': per dire quali sono vuoti ne servono di piu'
const MIN_VISITS = 20; // sotto questa soglia «il giorno piu' pieno» sarebbe un caso
const STATE = `CASE WHEN lower(a.status) IN ('cancelled','canceled','annullato','deleted') THEN 'cancelled'
  WHEN lower(a.status)='no_show' THEN 'missed' WHEN lower(a.status) IN ('pending','attesa') THEN 'waiting' ELSE 'kept' END`;
// Gli appuntamenti vecchi hanno un servizio solo, scritto sull'appuntamento.
const LINES = `(SELECT aps.appointment_id,aps.service_id FROM public.appointment_services aps
  UNION SELECT a.appointment_id,a.service_id FROM public.appointments a WHERE a.service_id IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM public.appointment_services x WHERE x.appointment_id=a.appointment_id))`;
const numbers = row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)]));

/** Il mese scelto e quello prima. Se il mese e' in corso si confrontano gli stessi giorni, non un mese intero. */
export function monthWindows(month, now = new Date()) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))) throw Object.assign(new Error('invalid_month'), { code: 'invalid_month' });
  const here = DateTime.fromJSDate(now, { zone: ZONE }), start = DateTime.fromISO(`${month}-01`, { zone: ZONE });
  if (start > here) throw Object.assign(new Error('invalid_month'), { code: 'invalid_month' });
  const end = start.plus({ months: 1 }), current = here < end, beforeStart = start.minus({ months: 1 });
  const sameDay = beforeStart.plus({ days: here.day - 1 }).set({ hour: here.hour, minute: here.minute });
  return { start, end, current, until: current ? here : end, beforeStart, beforeUntil: current ? DateTime.min(sameDay, start) : start };
}

async function totals(db, from, until) {
  const visits = await db.query(`WITH visits AS (SELECT a.client_id,a.start_time,${STATE} AS state FROM public.appointments a WHERE a.start_time<$2),
      firsts AS (SELECT client_id,min(start_time) AS first FROM visits WHERE state='kept' GROUP BY client_id)
    SELECT count(*) FILTER (WHERE state='kept') AS kept, count(*) FILTER (WHERE state='cancelled') AS cancelled, count(*) FILTER (WHERE state='missed') AS missed,
      count(DISTINCT client_id) FILTER (WHERE state='kept') AS clients, count(DISTINCT client_id) FILTER (WHERE state='kept' AND first>=$1) AS fresh
    FROM visits LEFT JOIN firsts USING(client_id) WHERE start_time>=$1`, [from.toJSDate(), until.toJSDate()]);
  return numbers(visits.rows[0]);
}

const minutes = text => { const [h, m] = String(text).split(':').map(Number); return h * 60 + m; };
const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));

/**
 * Quanto e' pieno ogni giorno della settimana, ora per ora: minuti occupati su minuti disponibili.
 * days: i giorni guardati; hours: gli orari di oggi; people: chi lavora adesso; visits: gli appuntamenti in minuti dalla mezzanotte.
 */
export function fillRate({ days, hours, breaks = [], closed = [], people, daysOff = [], timeOff = [], visits }) {
  const open = new Map(hours.filter(day => !day.closed).map(day => [day.weekday, { from: minutes(day.open), to: minutes(day.close) }]));
  if (!open.size || !days.length || !people.length) return null;
  const first = Math.min(...[...open.values()].map(day => Math.floor(day.from / 60))), last = Math.max(...[...open.values()].map(day => Math.ceil(day.to / 60)));
  const slots = Array.from({ length: last - first }, (_, i) => first + i);
  const pauses = weekday => breaks.filter(pause => pause.weekday === weekday).map(pause => [minutes(pause.start), minutes(pause.end)]);
  /** i minuti di [from,to) che cadono in quell'ora, a negozio aperto e fuori dalla pausa */
  const usable = (weekday, hour, from = 0, to = 1440) => {
    const day = open.get(weekday), a = Math.max(from, hour * 60, day.from), b = Math.min(to, hour * 60 + 60, day.to);
    return b <= a ? 0 : b - a - pauses(weekday).reduce((sum, [start, end]) => sum + overlap(a, b, start, end), 0);
  };
  const cells = new Map([...open.keys()].map(weekday => [weekday, slots.map(() => ({ room: 0, busy: 0 }))]));
  const shut = new Set(closed), weekdayOf = iso => DateTime.fromISO(iso, { zone: 'utc' }).weekday, looked = new Set(days);
  const works = (person, day, weekday) => person.since <= day && !shut.has(day) &&
    !daysOff.some(off => off.id === person.id && off.weekday === weekday) && !timeOff.some(off => off.id === person.id && off.from <= day && off.to >= day);
  for (const day of looked) {
    const weekday = weekdayOf(day), row = cells.get(weekday);
    const staff = row ? people.filter(person => works(person, day, weekday)).length : 0;
    if (staff) slots.forEach((hour, i) => { row[i].room += staff * usable(weekday, hour); });
  }
  let counted = 0;
  for (const visit of visits) {
    const weekday = weekdayOf(visit.day), row = cells.get(weekday), person = people.find(one => one.id === visit.id);
    if (!row || !person || !looked.has(visit.day) || !works(person, visit.day, weekday)) continue;
    counted += 1;
    slots.forEach((hour, i) => { row[i].busy += usable(weekday, hour, visit.from, visit.to); });
  }
  const percent = parts => { const room = parts.reduce((sum, part) => sum + part.room, 0); return room ? Math.min(100, Math.round(parts.reduce((sum, part) => sum + part.busy, 0) / room * 100)) : null; };
  const halves = [...cells].flatMap(([weekday, row]) => [['mattina', hour => hour < 13], ['pomeriggio', hour => hour >= 13]]
    .map(([half, when]) => ({ weekday, half, percent: percent(row.filter((_, i) => when(slots[i]))) })).filter(part => part.percent !== null))
    .sort((a, b) => b.percent - a.percent || a.weekday - b.weekday);
  const clear = counted >= MIN_VISITS && halves.length > 1 && halves[0].percent > halves.at(-1).percent;
  return { hours: slots, days: [...cells].sort(([a], [b]) => a - b).map(([weekday, row]) => ({ weekday, cells: row.map(cell => percent([cell])) })),
    fullest: clear ? halves[0] : null, emptiest: clear ? halves.at(-1) : null };
}

async function loadFill(db, windows, firstVisit) {
  const until = windows.current ? windows.until.startOf('day') : windows.end; // oggi non e' ancora finito
  const from = DateTime.max(until.minus({ weeks: FILL_WEEKS }), firstVisit.startOf('day'));
  const days = [];
  for (let day = from; day < until; day = day.plus({ days: 1 })) days.push(day.toISODate());
  if (!days.length) return null;
  const range = [days[0], days.at(-1)], rows = async (sql, values = []) => (await db.query(sql, values)).rows;
  const [hours, breaks, closed, people, daysOff, timeOff, visits] = await Promise.all([
    rows(`SELECT weekday::int,is_closed AS closed,to_char(open_time,'HH24:MI') AS open,to_char(close_time,'HH24:MI') AS close FROM public.salon_business_hours`),
    rows(`SELECT weekday::int,to_char(start_time,'HH24:MI') AS start,to_char(end_time,'HH24:MI') AS "end" FROM public.salon_lunch_breaks`),
    rows(`SELECT to_char(day,'YYYY-MM-DD') AS day FROM public.salon_closed_dates WHERE day BETWEEN $1 AND $2`, range),
    // Chi e' arrivato da poco non rende vuoti i mesi in cui non c'era.
    rows(`SELECT p.professional_id::int AS id,to_char(least(p.created_at,(SELECT min(a.start_time) FROM public.appointments a WHERE a.professional_id=p.professional_id)) AT TIME ZONE '${ZONE}','YYYY-MM-DD') AS since
      FROM public.professionals p WHERE p.is_active`),
    rows('SELECT professional_id::int AS id,weekday::int FROM public.professional_unavailable_weekdays'),
    rows(`SELECT professional_id::int AS id,to_char(start_day,'YYYY-MM-DD') AS "from",to_char(end_day,'YYYY-MM-DD') AS "to" FROM public.professional_time_off WHERE end_day>=$1 AND start_day<=$2`, range),
    rows(`SELECT id,to_char(s,'YYYY-MM-DD') AS day,(extract(hour FROM s)*60+extract(minute FROM s))::int AS "from",
        CASE WHEN e::date>s::date THEN 1440 ELSE (extract(hour FROM e)*60+extract(minute FROM e))::int END AS "to"
      FROM (SELECT a.professional_id::int AS id,a.start_time AT TIME ZONE '${ZONE}' AS s,a.end_time AT TIME ZONE '${ZONE}' AS e
        FROM public.appointments a WHERE a.start_time>=$1 AND a.start_time<$2 AND a.professional_id IS NOT NULL AND ${STATE}='kept') v`, [from.toJSDate(), until.toJSDate()]),
  ]);
  const rate = fillRate({ days, hours, breaks, closed: closed.map(row => row.day), people, daysOff, timeOff, visits });
  return rate && { from: range[0], to: range[1], ...rate };
}

export async function salonNumbers(db, { month, now = new Date() } = {}) {
  const windows = monthWindows(month || DateTime.fromJSDate(now, { zone: ZONE }).toFormat('yyyy-MM'), now);
  const { start, end, until, current, beforeStart, beforeUntil } = windows, name = date => date.toFormat('yyyy-MM');
  const oldest = (await db.query('SELECT min(start_time) AS first FROM public.appointments')).rows[0].first;
  if (!oldest || oldest > now) return { month: name(start), current, first: null };
  const firstVisit = DateTime.fromJSDate(oldest, { zone: ZONE }), thisMonth = DateTime.fromJSDate(now, { zone: ZONE }).startOf('month');
  // Dodici mesi fino a oggi; se si guarda piu' indietro, fino al mese scelto.
  const lastBar = start >= thisMonth.minus({ months: 11 }) ? thisMonth : start, firstBar = DateTime.max(lastBar.minus({ months: 11 }), firstVisit.startOf('month'));
  const [kept, before, ahead, trend, services, value, fill] = await Promise.all([
    totals(db, start, until), totals(db, beforeStart, beforeUntil),
    current ? db.query(`SELECT count(*)::int AS n FROM public.appointments a WHERE a.start_time>=$1 AND a.start_time<$2 AND ${STATE}='kept'`, [until.toJSDate(), end.toJSDate()]) : { rows: [{ n: 0 }] },
    db.query(`SELECT month,count(*) FILTER (WHERE state='kept')::int AS kept,count(*) FILTER (WHERE state='cancelled')::int AS cancelled,count(*) FILTER (WHERE state='missed')::int AS missed
      FROM (SELECT to_char(a.start_time AT TIME ZONE '${ZONE}','YYYY-MM') AS month,${STATE} AS state FROM public.appointments a WHERE a.start_time>=$1 AND a.start_time<$2) v GROUP BY month`,
      [firstBar.toJSDate(), DateTime.min(lastBar.plus({ months: 1 }), DateTime.fromJSDate(now)).toJSDate()]),
    db.query(`SELECT s.service_name AS name,count(*)::int AS count FROM public.appointments a JOIN ${LINES} l USING(appointment_id) JOIN public.services s ON s.service_id=l.service_id
      WHERE a.start_time>=$1 AND a.start_time<$2 AND ${STATE}='kept' GROUP BY s.service_id,s.service_name ORDER BY count DESC,s.service_name`, [start.toJSDate(), until.toJSDate()]),
    // Il prezzo e' quello di listino di oggi: quanto e' stato pagato davvero synk non lo sa.
    db.query(`SELECT COALESCE(sum(price) FILTER (WHERE known),0)::float8 AS value,count(*) FILTER (WHERE NOT known)::int AS unpriced FROM (
      SELECT a.appointment_id,sum(s.base_price) AS price,count(s.service_id)>0 AND bool_and(s.base_price IS NOT NULL) AS known
      FROM public.appointments a LEFT JOIN ${LINES} l USING(appointment_id) LEFT JOIN public.services s ON s.service_id=l.service_id
      WHERE a.start_time>=$1 AND a.start_time<$2 AND ${STATE}='kept' GROUP BY a.appointment_id) priced`, [start.toJSDate(), until.toJSDate()]),
    loadFill(db, windows, firstVisit),
  ]);
  const months = [];
  for (let bar = firstBar; bar <= lastBar; bar = bar.plus({ months: 1 })) months.push(trend.rows.find(row => row.month === name(bar)) || { month: name(bar), kept: 0, cancelled: 0, missed: 0 });
  return { month: name(start), current, first: name(firstVisit), now: { ...kept, ...value.rows[0], ahead: ahead.rows[0].n }, before: { month: name(beforeStart), ...before }, months, services: services.rows, fill };
}
