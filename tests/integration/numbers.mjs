/** I numeri del mese contati da PostgreSQL vero, con un anno di appuntamenti inventati e un «adesso» fisso. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { testPool, resetDatabase, seed } from './helpers.mjs';
import { salonNumbers } from '../../src/services/analytics.js';

const pool = testPool(); let ids, clients;
const NOW = new Date('2026-12-15T11:00:00Z'); // martedi', mezzogiorno a Roma
const one = async (sql, values) => (await pool.query(sql, values)).rows[0];
async function visit(client, start, { status = 'confirmed', services = [ids.service], pro = ids.pro, minutes = 60, legacy = false } = {}) {
  const row = await one(`INSERT INTO public.appointments(client_id,professional_id,service_id,start_time,end_time,status)
    VALUES($1,$2,$3,$4::timestamptz,$4::timestamptz+$5*interval '1 minute',$6) RETURNING appointment_id AS id`, [clients[client], pro, services[0] ?? null, start, minutes, status]);
  if (!legacy) for (const [order, service] of services.entries()) await pool.query('INSERT INTO public.appointment_services(appointment_id,service_id,duration_min,sort_order) VALUES($1,$2,30,$3)', [row.id, service, order]);
}
before(async () => {
  await resetDatabase(pool); ids = await seed(pool); clients = [ids.client];
  for (const name of ['Bea', 'Ciro', 'Dina']) clients.push((await one('INSERT INTO public.clients(full_name) VALUES($1) RETURNING client_id AS id', [name])).id);
  await pool.query('UPDATE public.services SET base_price=20 WHERE service_id=$1', [ids.service]);
  ids.colour = (await one("INSERT INTO public.services(service_name,default_duration_min,base_price) VALUES('Second treatment',30,35.5) RETURNING service_id AS id")).id;
  ids.free = (await one("INSERT INTO public.services(service_name,default_duration_min) VALUES('On request',30) RETURNING service_id AS id")).id;
});
after(async () => { await pool.end(); });

test('senza appuntamenti passati non si inventano numeri', async () => {
  assert.deepEqual(await salonNumbers(pool, { now: NOW }), { month: '2026-12', current: true, first: null });
});
test('conta il mese in corso fino a adesso e lo confronta con gli stessi giorni di quello prima', async () => {
  await visit(0, '2026-10-20T10:00:00+02:00');
  // novembre: tre entro il 15 a mezzogiorno, uno dopo
  await visit(0, '2026-11-03T10:00:00+01:00'); await visit(1, '2026-11-04T10:00:00+01:00'); await visit(1, '2026-11-05T10:00:00+01:00', { status: 'canceled' }); await visit(1, '2026-11-20T10:00:00+01:00');
  // dicembre
  await visit(0, '2026-12-01T00:30:00+01:00', { services: [ids.service, ids.colour] }); // mezzanotte e mezza: a Roma e' gia' dicembre
  await visit(1, '2026-12-09T09:00:00+01:00', { status: 'completed', legacy: true });
  await visit(2, '2026-12-10T09:00:00+01:00', { services: [ids.free] });
  await visit(2, '2026-12-11T09:00:00+01:00', { status: 'CANCELLED' });
  await visit(3, '2026-12-11T10:00:00+01:00', { status: 'no_show' });
  await visit(3, '2026-12-11T12:00:00+01:00', { status: 'pending' }); // mai approvato: non e' venuto nessuno
  await visit(1, '2026-12-22T09:00:00+01:00'); await visit(1, '2026-12-23T09:00:00+01:00', { status: 'cancelled' }); // deve ancora arrivare
  const result = await salonNumbers(pool, { now: NOW });
  assert.deepEqual([result.month, result.current, result.first], ['2026-12', true, '2026-10']);
  assert.deepEqual(result.now, { kept: 3, cancelled: 1, missed: 1, clients: 3, fresh: 1, value: 75.5, unpriced: 1, ahead: 1 });
  assert.deepEqual(result.before, { month: '2026-11', kept: 2, cancelled: 1, missed: 0, clients: 2, fresh: 1 });
  assert.deepEqual(result.months, [{ month: '2026-10', kept: 1, cancelled: 0, missed: 0 }, { month: '2026-11', kept: 3, cancelled: 1, missed: 0 }, { month: '2026-12', kept: 3, cancelled: 1, missed: 1 }]);
  assert.deepEqual(result.services, [{ name: 'Synthetic treatment', count: 2 }, { name: 'On request', count: 1 }, { name: 'Second treatment', count: 1 }]);
});
test('un mese finito si conta intero, un mese vuoto resta a zero', async () => {
  const november = await salonNumbers(pool, { month: '2026-11', now: NOW });
  assert.deepEqual([november.current, november.now.kept, november.now.ahead, november.before.kept, november.months.at(-1).month], [false, 3, 0, 1, '2026-12']);
  const spring = await salonNumbers(pool, { month: '2026-09', now: NOW });
  assert.deepEqual([spring.now.kept, spring.now.value, spring.fill, spring.services], [0, 0, null, []]);
  await assert.rejects(salonNumbers(pool, { month: '2027-01', now: NOW }), { code: 'invalid_month' });
});
test('quanto siete pieni usa orari, pause, ferie e chiusure veri, e oggi non conta', async () => {
  await pool.query("INSERT INTO public.salon_lunch_breaks(weekday,start_time,end_time) VALUES(3,'13:00','14:00')");
  await pool.query("INSERT INTO public.salon_closed_dates(day) VALUES('2026-12-08')");
  await pool.query("INSERT INTO public.professional_time_off(professional_id,start_day,end_day) VALUES($1,'2026-11-09','2026-11-14')", [ids.pro]);
  const { fill } = await salonNumbers(pool, { now: NOW });
  assert.deepEqual([fill.from, fill.to], ['2026-10-20', '2026-12-14'], 'otto settimane, fino a ieri');
  const cell = (weekday, hour) => fill.days.find(day => day.weekday === weekday).cells[fill.hours.indexOf(hour)];
  // mercoledi': 21 e 28 ottobre, 4 18 e 25 novembre, 2 e 9 dicembre (l'11 novembre era in ferie). Un'ora piena il 9 alle 9, una il 4 alle 10.
  assert.equal(cell(3, 9), Math.round(100 / 7)); assert.equal(cell(3, 10), Math.round(100 / 7)); assert.equal(cell(3, 13), null); assert.equal(cell(3, 15), 0);
  assert.equal(fill.fullest, null);
});
test('fra i numeri non c’e’ nessun nome di cliente o di chi lavora', async () => {
  const text = JSON.stringify(await salonNumbers(pool, { now: NOW }));
  for (const name of ['Bea', 'Ciro', 'Dina', 'Synthetic client', 'Synthetic operator', 'operator@example.com']) assert.equal(text.includes(name), false, name);
});
