process.env.TZ = 'Europe/Rome';
import test from 'node:test';
import assert from 'node:assert/strict';
import { condenseNews, newsLine, teamMessage, sendTeamNotices, sendTeamCode } from '../src/services/team-notices.js';
import { checkCalendarAccess } from '../src/services/calendar-access.js';
import { createAdminApp } from '../src/services/admin-server.js';

const token = 'synthetic-admin-token-for-offline-tests-only';
const now = new Date('2026-12-15T11:00:00Z'); // martedi, mezzogiorno a Roma
const event = extra => ({ event_id: 1, kind: 'created', source: 'whatsapp', happened_at: '2026-12-15T10:59:00Z', appointment_id: 10, professional_id: 2, previous_professional_id: null, start_time: '2026-12-16T09:00:00Z', previous_start_time: null,
  chat_id: null, client_name: 'Ada Po', professional_name: 'Marta Verdi', service_names: 'Tagliando', chat_name: null, ...extra });
const marta = { role: 'operatore', professional_id: 2 }, desk = { role: 'banco', professional_id: null }, luca = { role: 'operatore', professional_id: 1 };

test('più modifiche allo stesso appuntamento diventano una riga: conta com’è andata a finire', () => {
  const kinds = list => condenseNews(list).map(item => item.kind);
  assert.deepEqual(kinds([event(), event({ event_id: 2, kind: 'moved', start_time: '2026-12-16T10:00:00Z' })]), ['created']);
  assert.deepEqual(kinds([event(), event({ event_id: 2, kind: 'cancelled' })]), [], 'preso e disdetto prima dell’avviso: non è una novità');
  const [moved] = condenseNews([event({ kind: 'moved', previous_start_time: '2026-12-16T08:00:00Z' }), event({ event_id: 2, kind: 'moved', previous_start_time: '2026-12-16T09:00:00Z', start_time: '2026-12-16T11:00:00Z' })]);
  assert.deepEqual([moved.previous_start_time, moved.start_time], ['2026-12-16T08:00:00Z', '2026-12-16T11:00:00Z']);
  assert.deepEqual(kinds([event({ appointment_id: null, kind: 'person_wanted' }), event({ appointment_id: null, kind: 'person_wanted' })]), ['person_wanted', 'person_wanted']);
  assert.deepEqual(kinds([event(), event({ appointment_id: 11 })]), ['created', 'created']);
});

test('ognuno legge la sua frase: a chi passa, a chi non è più, al banco con il nome di chi lavora', () => {
  const passed = event({ kind: 'moved', previous_professional_id: 1 });
  assert.match(newsLine(passed, marta, now), /^Passa a te: \*.*alle 10:00\*, Ada Po, Tagliando$/);
  assert.match(newsLine(passed, luca, now), /^Non è più tuo: \*.*alle 10:00\*, Ada Po, Tagliando, con Marta Verdi$/);
  assert.match(newsLine(event({ kind: 'requested' }), desk, now), /^Da confermare: .*con Marta Verdi$/);
  assert.match(newsLine(event({ kind: 'moved', previous_start_time: '2026-12-16T08:00:00Z' }), marta, now), /^Spostato: Ada Po, Tagliando, da .*alle 09:00 a \*.*alle 10:00\*$/);
  assert.equal(newsLine(event({ kind: 'person_wanted', appointment_id: null, chat_id: '393331112233@c.us' }), desk, now), 'Vuole parlare con una persona: +393331112233');
  assert.equal(newsLine(event({ kind: 'completed' }), desk, now), '');
});

test('un messaggio solo, con al massimo dieci righe', () => {
  assert.match(teamMessage([event()], marta, now), /^synk · Nuovo: /);
  assert.equal(teamMessage([event({ kind: 'completed' })], desk, now), '');
  const many = teamMessage(Array.from({ length: 13 }, (_, i) => event({ appointment_id: i + 1, client_name: `Cliente ${i}` })), marta, now);
  assert.equal(many.split('\n').filter(line => line.startsWith('• ')).length, 10); assert.match(many, /E altre 3: guarda dal telefono\.$/);
});

test('di notte non si legge nemmeno il database', async () => {
  const db = { query: async () => { throw new Error('must not query'); } };
  assert.deepEqual(await sendTeamNotices({ db, send: async () => {}, now: new Date('2026-12-15T22:30:00Z') }), { sent: 0 });
});

test('se un altro giro ha già preso le novità, questo non manda niente', async () => {
  let sends = 0;
  const db = { query: async sql => (sql.includes('FROM public.team_members m') ? { rows: [{ member_id: 1, role: 'operatore', professional_id: 2, whatsapp: '393330000000', notified_event_id: 0 }] } : sql.startsWith('SELECT n.') ? { rows: [event()] } : { rowCount: 0, rows: [] }) };
  assert.deepEqual(await sendTeamNotices({ db, send: async () => { sends++; }, now }), { sent: 0 }); assert.equal(sends, 0);
});

test('un numero sbagliato non arriva a WhatsApp', async () => {
  const db = { query: async () => { throw new Error('must not query'); } };
  for (const phone of ['', 'abc', '123', '1'.repeat(16)]) await assert.rejects(sendTeamCode(db, { memberId: 1, phone }, async () => {}), { code: 'invalid_phone' });
});

test('calendari: si legge solo il permesso, e un errore di rete non diventa “non condiviso”', async () => {
  const asked = [], people = [['a@example.com', 'writer'], ['b@example.com', 'reader'], ['c@example.com', 404], ['d@example.com', 500], [null, null]];
  const db = { query: async () => ({ rows: people.map(([email], i) => ({ professional_id: i + 1, full_name: `P${i}`, email })) }) };
  const calendar = { events: { list: async query => { asked.push(query); const level = people.find(([email]) => email === query.calendarId)?.[1] ?? 'owner'; if (typeof level === 'number') throw Object.assign(new Error('x'), { code: level }); return { data: { accessRole: level } }; } } };
  const report = await checkCalendarAccess({ db, calendar, salonCalendarId: 'salone@example.com', shareWith: 'synk@example.com' });
  assert.deepEqual(report.people.map(person => person.access), ['ok', 'readonly', 'missing', 'error', 'missing']);
  assert.equal(report.salon, 'ok'); assert.ok(asked.every(query => query.fields === 'accessRole'));
});

test('rotte nuove: servono il token, il QR nasce qui e il codice parte solo se WhatsApp è collegato', async t => {
  const state = { online: false, dbPool: { query: async () => ({ rowCount: 1, rows: [{}] }) }, whatsappNumber: '393339999999' }, sent = [];
  const server = createAdminApp(state, { sendText: async (to, text) => { sent.push({ to, text }); } }, { token }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const previous = process.env.ADMIN_TOKEN; process.env.ADMIN_TOKEN = token; t.after(() => { if (previous === undefined) delete process.env.ADMIN_TOKEN; else process.env.ADMIN_TOKEN = previous; });
  const post = async (path, body, auth = true) => { const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { 'X-Admin-Token': token } : {}) }, body: JSON.stringify(body) }); return [response.status, await response.json().catch(() => null)]; };
  assert.equal((await post('/api/qr', { text: 'x' }, false))[0], 401); assert.equal((await post('/api/team/code', { memberId: 1 }, false))[0], 401);
  const [status, { qr }] = await post('/api/qr', { text: 'http://192.168.1.20:8787/#c=' + 'a'.repeat(32) });
  assert.equal(status, 200); assert.match(qr, /^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'la dashboard accetta solo questo formato');
  for (const text of ['', 5, 'x'.repeat(301)]) assert.equal((await post('/api/qr', { text }))[0], 400);
  assert.deepEqual(await post('/api/team/code', { memberId: 1, phone: '393331112233' }), [503, { error: 'client_not_ready' }]);
  state.online = true;
  assert.deepEqual(await post('/api/team/code', { memberId: 1, phone: '393339999999' }), [409, { error: 'team_phone_is_bot' }]);
  assert.equal((await post('/api/team/code', { memberId: 1, phone: '393331112233' }))[0], 200);
  assert.equal(sent[0].to, '393331112233@c.us'); assert.match(sent[0].text, /\*\d{6}\*/);
  assert.deepEqual(await post('/api/team/code/confirm', { memberId: 1, code: 'abc' }), [422, { error: 'team_code_wrong' }]);
});
