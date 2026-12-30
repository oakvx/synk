/** I conti della pagina «Numeri» che non hanno bisogno del database. Le interrogazioni si provano in tests/integration/numbers.mjs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { fillRate, monthWindows } from '../src/services/analytics.js';

const iso = date => date.toFormat("yyyy-MM-dd'T'HH:mm");
test('un mese in corso si confronta con gli stessi giorni del mese prima', () => {
  const w = monthWindows('2026-12', new Date('2026-12-15T09:30:00Z'));
  assert.equal(w.current, true);
  assert.deepEqual([w.start, w.until, w.beforeStart, w.beforeUntil].map(iso), ['2026-12-01T00:00', '2026-12-15T10:30', '2026-11-01T00:00', '2026-11-15T10:30']);
  const closed = monthWindows('2026-11', new Date('2026-12-15T09:30:00Z'));
  assert.deepEqual([closed.current, iso(closed.until), iso(closed.beforeStart), iso(closed.beforeUntil)], [false, '2026-12-01T00:00', '2026-10-01T00:00', '2026-11-01T00:00']);
});
test('il 31 non sconfina nel mese dopo, e il cambio dell’ora non sposta il confronto', () => {
  assert.equal(iso(monthWindows('2026-03', new Date('2026-03-31T10:00:00Z')).beforeUntil), '2026-03-01T00:00');
  assert.equal(iso(monthWindows('2026-10', new Date('2026-10-26T09:00:00Z')).beforeUntil), '2026-09-26T10:00');
  assert.equal(monthWindows('2027-01', new Date('2026-12-31T23:30:00Z')).current, true, 'a Roma e’ gia’ gennaio');
});
test('mesi scritti male o futuri si rifiutano', () => {
  for (const month of ['2026-13', '2026-1', 'dicembre', "2026-12' OR 1=1", ['2026-12', '2026-11'], '2027-02']) assert.throws(() => monthWindows(month, new Date('2026-12-15T09:30:00Z')), { code: 'invalid_month' });
});

const hours = [1, 2, 3, 4, 5, 6, 7].map(weekday => ({ weekday, closed: weekday === 7, open: '09:00', close: weekday === 6 ? '12:30' : '18:00' }));
const breaks = [1, 2, 3, 4, 5].map(weekday => ({ weekday, start: '13:00', end: '14:00' }));
const people = [{ id: 1, since: '2026-01-01' }, { id: 2, since: '2026-01-01' }];
const week = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']; // da lunedi' a domenica
const at = (rate, weekday, hour) => rate.days.find(day => day.weekday === weekday).cells[rate.hours.indexOf(hour)];

test('quanto siete pieni: minuti occupati su minuti di lavoro di tutti', () => {
  const rate = fillRate({ days: week, hours, breaks, people, visits: [{ id: 1, day: '2026-12-07', from: 540, to: 600 }, { id: 2, day: '2026-12-07', from: 570, to: 630 }] });
  assert.equal(at(rate, 1, 9), 75); assert.equal(at(rate, 1, 10), 25); assert.equal(at(rate, 2, 9), 0);
  assert.equal(at(rate, 1, 13), null, 'in pausa non si e’ ne’ pieni ne’ vuoti');
  assert.equal(at(rate, 6, 14), null, 'sabato pomeriggio e’ chiuso');
  assert.equal(rate.days.some(day => day.weekday === 7), false, 'domenica non compare');
  assert.deepEqual([rate.hours[0], rate.hours.at(-1)], [9, 17]);
  assert.equal(rate.fullest, null, 'con due appuntamenti non si danno consigli');
});
test('ferie, giorni liberi, chiusure e chi e’ appena arrivato non contano come ore vuote', () => {
  const visits = [{ id: 1, day: '2026-12-07', from: 540, to: 600 }];
  const base = { days: week, hours, breaks, people, visits };
  assert.equal(at(fillRate(base), 1, 9), 50);
  assert.equal(at(fillRate({ ...base, timeOff: [{ id: 2, from: '2026-12-01', to: '2026-12-07' }] }), 1, 9), 100);
  assert.equal(at(fillRate({ ...base, daysOff: [{ id: 2, weekday: 1 }] }), 1, 9), 100);
  assert.equal(at(fillRate({ ...base, people: [people[0], { id: 2, since: '2026-12-09' }] }), 1, 9), 100);
  assert.equal(at(fillRate({ ...base, closed: ['2026-12-07'], visits: [] }), 1, 9), null);
  assert.equal(at(fillRate({ ...base, visits: [{ id: 9, day: '2026-12-07', from: 540, to: 600 }] }), 1, 9), 0, 'chi non lavora piu’ qui non riempie le ore degli altri');
});
test('dice il momento piu’ pieno e quello da riempire solo quando ci sono abbastanza appuntamenti', () => {
  const visits = Array.from({ length: 24 }, (_, i) => ({ id: 1 + i % 2, day: i < 16 ? '2026-12-11' : '2026-12-08', from: (i < 16 ? 840 : 540) + Math.floor(i / 2) % 8 * 30, to: (i < 16 ? 870 : 570) + Math.floor(i / 2) % 8 * 30 }));
  const rate = fillRate({ days: week, hours, breaks, people, visits });
  assert.deepEqual([rate.fullest.weekday, rate.fullest.half, rate.fullest.percent], [5, 'pomeriggio', 100]);
  assert.equal(rate.emptiest.percent, 0);
  assert.equal(fillRate({ days: week, hours: hours.map(day => ({ ...day, closed: true })), people, visits }), null);
  assert.equal(fillRate({ days: week, hours, people: [], visits }), null);
});
