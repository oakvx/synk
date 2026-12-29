import test from 'node:test';
import assert from 'node:assert/strict';
import { freeStarts, hhmm, isOff, mergeIntervals, openIntervals, subtractInterval } from '../src/core/util/slots.js';
import { createBusyReader } from '../src/services/gcal/busy.js';
import { italianHolidays } from '../src/core/util/italian-holidays.js';
import { seedHolidayClosures } from '../src/services/holiday-closures.js';

const monday = new Date(2026, 11, 14, 12);
const at = text => { const [h, m] = text.split(':'); return new Date(2026, 11, 14, h, m).getTime(); };
const span = (from, to) => [at(from), at(to)];
const starts = options => freeStarts({ open: [span('09:00', '13:00')], busy: [], ...options }).map(hhmm);

test('un trattamento da 45 minuti si prenota ogni mezz’ora, non ogni 45', () => {
  assert.deepEqual(starts({ durationMin: 45 }).slice(0, 4), ['09:00', '09:30', '10:00', '10:30']);
  assert.equal(starts({ durationMin: 45 }).at(-1), '12:00', 'finisce entro la chiusura');
});
test('un impegno blocca chi lo attraversa e apre il posto subito dopo', () => {
  const free = starts({ durationMin: 30, busy: [span('09:50', '10:20')] });
  assert.deepEqual(free.slice(0, 4), ['09:00', '10:20', '10:30', '11:00']);
});
test('un buco troppo corto non viene offerto, un impegno dopo la chiusura non sposta gli orari', () => {
  assert.deepEqual(freeStarts({ open: [span('09:00', '10:00')], busy: [span('09:00', '09:40')], durationMin: 30 }), []);
  assert.deepEqual(freeStarts({ open: [span('09:00', '10:00')], busy: [span('12:00', '13:00')], durationMin: 60 }).map(hhmm), ['09:00']);
});
test('la pausa pranzo separa mattina e pomeriggio', () => {
  const config = { businessHours: { 1: ['09:00', '13:00', '14:00', '18:00'], 0: ['10:00', '12:00'] } };
  assert.equal(openIntervals(config, monday).length, 2);
  const free = freeStarts({ open: openIntervals(config, monday), busy: [], durationMin: 60 }).map(hhmm);
  assert.ok(free.includes('12:00') && !free.includes('12:30') && free.includes('14:00'));
  assert.equal(openIntervals(config, new Date(2026, 11, 13, 12)).length, 1, 'la domenica e\' la chiave 0');
});
test('oggi non si offrono orari gia\' passati', () => {
  assert.deepEqual(starts({ durationMin: 30, notBefore: at('11:45') }), ['12:00', '12:30']);
});
test('assenze: solo nei giorni indicati, estremi compresi', () => {
  const rules = [{ type: 'range', start: '2026-12-15', end: '2026-12-16' }, { type: 'weekday', days: [7] }];
  const off = [13, 14, 15, 16, 17].map(day => isOff(rules, new Date(2026, 11, day, 12)));
  assert.deepEqual(off, [true, false, true, true, false]);
});
test('intervalli: unione e sottrazione del proprio appuntamento', () => {
  assert.deepEqual(mergeIntervals([[5, 8], [1, 3], [2, 4]]), [[1, 4], [5, 8]]);
  assert.deepEqual(subtractInterval([[1, 10]], [4, 6]), [[1, 4], [6, 10]]);
});
test('durata non valida: errore, mai orari a caso', () => assert.throws(() => starts({ durationMin: 0 }), /invalid_duration/));

test('Google: calendario operatrice e salone in una sola richiesta, risposta riusata per poco', async () => {
  const asked = []; let time = 0;
  const reader = createBusyReader({ now: () => time, getCalendarClient: async () => ({ freebusy: { query: async ({ requestBody }) => {
    asked.push(requestBody.items.map(item => item.id));
    return { data: { calendars: { pro: { busy: [] }, salone: { busy: [{ start: '2026-12-14T09:00:00Z', end: '2026-12-14T09:30:00Z' }] } } } };
  } } }) });
  const busy = await reader.busyByCalendar(monday, ['pro', 'salone', 'pro', null]);
  assert.deepEqual(asked, [['pro', 'salone']]);
  assert.equal(busy.get('salone').length, 1);
  await reader.busyByCalendar(monday, ['salone', 'pro']);
  assert.equal(asked.length, 1);
  await reader.busyByCalendar(monday, ['salone', 'pro'], { fresh: true });
  time += 60_000;
  await reader.busyByCalendar(monday, ['salone', 'pro']);
  assert.equal(asked.length, 3);
});
for (const [name, response] of Object.entries({
  'errore su un calendario': { data: { calendars: { pro: { errors: [{ reason: 'notFound' }], busy: [] } } } },
  'calendario mancante': { data: { calendars: {} } }, 'risposta vuota': null,
  'intervallo rotto': { data: { calendars: { pro: { busy: [{ start: 'x', end: 'y' }] } } } } })) {
  test(`Google, ${name}: non si presume libero`, async () => {
    const reader = createBusyReader({ getCalendarClient: async () => ({ freebusy: { query: async () => response } }) });
    await assert.rejects(reader.busyByCalendar(monday, ['pro']), { code: 'CALENDAR_UNAVAILABLE' });
  });
}

test('feste italiane, compresi Pasquetta e il 4 ottobre dal 2026', () => {
  const days = italianHolidays(2025, 2027);
  for (const day of ['2025-04-21', '2026-04-06', '2027-03-29', '2026-10-04', '2026-12-26']) assert.ok(days.includes(day), day);
  assert.ok(!days.includes('2025-10-04'));
});
test('feste inserite una volta per anno: quella tolta dal salone non torna', async () => {
  const settings = {}, closed = new Set();
  const db = { query: async (sql, args) => {
    if (sql.startsWith('SELECT setting_value')) return { rows: settings[args[0]] ? [{ setting_value: settings[args[0]] }] : [] };
    if (sql.includes('salon_closed_dates')) { args[0].forEach(day => closed.add(day)); return { rowCount: args[0].length }; }
    settings[args[0]] = args[1]; return { rowCount: 1 };
  } };
  await seedHolidayClosures(db, new Date(2026, 11, 29));
  assert.ok(closed.has('2027-01-06') && closed.has('2027-12-25') && !closed.has('2026-12-25'), 'solo da oggi in poi');
  closed.delete('2027-01-06');
  assert.deepEqual(await seedHolidayClosures(db, new Date(2027, 0, 2)).then(r => r.added > 0), true, 'aggiunge il 2028');
  assert.ok(!closed.has('2027-01-06') && closed.has('2028-01-06'));
  assert.deepEqual(await seedHolidayClosures(db, new Date(2027, 5, 2)), { added: 0 });
});
