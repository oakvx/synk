/**
 * Orari prenotabili di un giorno. Funzioni pure: ricevono apertura, regole e impegni gia'
 * letti da PostgreSQL e Google Calendar, e restituiscono gli inizi possibili.
 */
const MINUTE = 60_000;
export const isoDay = date => (date.getDay() === 0 ? 7 : date.getDay());
export const ymd = date =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const hhmm = ms => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Millisecondi di un orario locale in quel giorno (corretto anche ai cambi dell'ora). */
function atTime(day, text) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(text || ''));
  return match ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(match[1]), Number(match[2])).getTime() : NaN;
}

/** ["09:00","13:00","14:00","18:00"] -> intervalli in millisecondi. */
export function openIntervals(config, day) {
  const iso = isoDay(day);
  // La configurazione usa 0 per domenica (JavaScript), le chiusure 7 (ISO).
  const hours = config?.businessHours?.[iso % 7] ?? config?.businessHours?.[iso] ?? [];
  const spans = [];
  for (let i = 0; i + 1 < hours.length; i += 2) {
    const start = atTime(day, hours[i]), end = atTime(day, hours[i + 1]);
    if (end > start) spans.push([start, end]);
  }
  return spans;
}

/** L'operatrice non lavora quel giorno: giorno libero settimanale o assenza con date. */
export function isOff(rules, day) {
  const key = ymd(day), iso = String(isoDay(day));
  return (rules || []).some(rule => {
    if (rule.type === 'weekday') return (rule.days || []).map(String).includes(iso);
    if (rule.type === 'range') return key >= String(rule.start).slice(0, 10) && key <= String(rule.end).slice(0, 10);
    return false;
  });
}

export function mergeIntervals(intervals) {
  const out = [];
  for (const [start, end] of intervals.filter(([s, e]) => Number.isFinite(s) && e > s).sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

/** Toglie un intervallo dagli impegni: serve a spostare un appuntamento sopra il suo stesso orario. */
export function subtractInterval(intervals, [from, to]) {
  return intervals.flatMap(([start, end]) => (to <= start || from >= end ? [[start, end]] :
    [[start, Math.min(from, end)], [Math.max(to, start), end]].filter(([s, e]) => e > s)));
}

/**
 * Inizi possibili: ogni `stepMin` dall'apertura, piu' subito dopo ogni impegno, cosi' un
 * trattamento da 45 minuti si puo' prenotare alle 10:00 e non restano buchi morti in agenda.
 */
export function freeStarts({ open, busy, durationMin, stepMin = 30, notBefore = 0 }) {
  const duration = durationMin * MINUTE, step = stepMin * MINUTE;
  if (!(duration > 0) || !(step > 0)) throw new TypeError('invalid_duration');
  const taken = mergeIntervals(busy);
  const starts = new Set();
  for (const [from, to] of open) {
    const candidates = [];
    for (let at = from; at + duration <= to; at += step) candidates.push(at);
    for (const [, end] of taken) candidates.push(Math.ceil(end / (5 * MINUTE)) * 5 * MINUTE);
    for (const at of candidates) {
      if (at < from || at + duration > to || at < notBefore) continue;
      if (!taken.some(([start, end]) => at < end && start < at + duration)) starts.add(at);
    }
  }
  return [...starts].sort((a, b) => a - b);
}
