/** Persone, telefoni, ruoli e avvisi con PostgreSQL e PHP veri. Il bot e WhatsApp sono finti. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { testPool, resetDatabase, seed, startDashboard, loginDashboard } from './helpers.mjs';
import { sendTeamNotices, sendTeamCode, confirmTeamCode, pruneAgendaEvents } from '../../src/services/team-notices.js';
import { requestHuman, deleteChatData } from '../../src/services/salon-operations.js';
import { applyCalendarChange } from '../../src/services/reconciliation/calendar-sync.js';

process.env.TZ = 'Europe/Rome';
process.env.ADMIN_TOKEN = 'synthetic-admin-token-for-team-tests-only';
const pool = testPool();
let ids, other, web, desk, botAnswer = () => null;
const phones = {};
const day = new Date(Date.now() + 3 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
const at = hour => `${day}T${hour}`;
const one = async (sql, args) => (await pool.query(sql, args)).rows[0];
const jobsDone = () => pool.query("UPDATE public.calendar_outbox SET status='done',finished_at=now() WHERE status='pending'");
const lastEvent = () => one('SELECT * FROM public.agenda_events ORDER BY event_id DESC LIMIT 1');

/** un telefono: ricorda il suo cookie come farebbe il browser */
function phone(agent = 'Mozilla/5.0 (iPhone)') {
  let cookie = '';
  const call = async (route, body, { query = '', headers = {} } = {}) => {
    const response = await fetch(`${web.bases.telefoni}/?r=${route}${query}`, { method: body ? 'POST' : 'GET',
      headers: { 'User-Agent': agent, ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json', 'X-Synk-Phone': '1' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const set = response.headers.getSetCookie().find(value => value.startsWith('synk_phone='));
    if (set) cookie = set.split(';')[0];
    call.setCookie = set || call.setCookie;
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  return call;
}
async function connect(memberId, agent) {
  const { status, data } = await desk('db_pairing_create', { id: memberId });
  assert.equal(status, 201);
  const call = phone(agent), joined = await call('join', { token: data.url.split('#c=')[1] });
  assert.equal(joined.status, 201);
  return call;
}
const agenda = async call => (await call('agenda', null, { query: `&from=${day}&to=${day}` })).data.appointments;

before(async () => {
  await resetDatabase(pool); ids = await seed(pool);
  other = Number((await one("INSERT INTO public.professionals(full_name,email) VALUES('Seconda persona','second@example.com') RETURNING professional_id")).professional_id);
  await pool.query('INSERT INTO public.professional_emails(professional_id,email) VALUES($1,$2)', [other, 'second@example.com']);
  await pool.query('INSERT INTO public.professional_services(professional_id,service_id) VALUES($1,$2)', [other, ids.service]);
  await pool.query("INSERT INTO public.client_contacts(client_id,type,value) VALUES($1,'phone','393331112233'),($1,'whatsapp_chat','393331112233@c.us')", [ids.client]);
  web = await startDashboard({ doors: ['dashboard', 'telefoni'], env: { SYNK_PHONES: '1' }, phonesFile: ports => ({ host: '127.0.0.1', port: ports.telefoni }),
    bot: call => botAnswer(call) || (call.path === '/api/calendar/check-slot' ? [200, { available: true }] : [200, { ok: true }]) });
  desk = await loginDashboard(web.bases.dashboard);
});
after(async () => { await web?.close(); await pool.end(); });

test('la squadra: chi ha un’agenda c’è già, chi sta al banco si aggiunge, i ruoli si cambiano', async () => {
  const start = (await desk('db_team')).data;
  assert.equal(start.mode, null);
  assert.deepEqual(start.phones, { on: true, ready: true, host: `127.0.0.1:${web.ports.telefoni}`, publicNetwork: false });
  assert.deepEqual(start.people.map(person => [person.name, person.role, person.memberId]), [['Seconda persona', 'operatore', null], ['Synthetic operator', 'operatore', null]]);
  assert.equal((await desk('db_start_save', { mode: 'squadra' })).status, 200);
  assert.equal((await desk('db_start_save', { mode: 'folla' })).status, 422);
  phones.own = (await desk('db_member_save', { professionalId: ids.pro })).data.id;
  phones.other = (await desk('db_member_save', { professionalId: other })).data.id;
  phones.desk = (await desk('db_member_save', { name: 'Persona al banco', role: 'banco' })).data.id;
  assert.equal((await desk('db_member_save', { name: 'Senza agenda', role: 'operatore' })).data.error, 'operator_needs_agenda');
  assert.equal((await desk('db_member_save', { professionalId: 999 })).status, 404);
  await desk('db_member_save', { professionalId: ids.pro, role: 'titolare' });
  await desk('db_member_save', { professionalId: ids.pro });
  assert.equal((await one('SELECT role FROM public.team_members WHERE member_id=$1', [phones.own])).role, 'titolare', 'aprire il QR non cambia il ruolo');
  await desk('db_member_save', { professionalId: ids.pro, role: 'operatore' });
  assert.equal((await desk('db_team')).data.mode, 'squadra');
});

test('l’invito vale una volta sola, scade e non resta scritto in chiaro', async () => {
  const invite = (await desk('db_pairing_create', { id: phones.own })).data;
  assert.match(invite.url, /^http:\/\/127\.0\.0\.1:\d+\/#c=[a-f0-9]{32}$/);
  assert.match(invite.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  const token = invite.url.split('#c=')[1], stored = await one('SELECT token_hash,code_hash FROM public.team_pairings WHERE member_id=$1', [phones.own]);
  assert.ok(!JSON.stringify(stored).includes(token) && !JSON.stringify(stored).includes(invite.code.replace('-', '')));
  const mine = phone(), joined = await mine('join', { token });
  assert.equal(joined.status, 201); assert.equal(joined.data.name, 'Synthetic operator'); assert.equal(joined.data.role, 'operatore');
  assert.match(mine.setCookie, /HttpOnly/i); assert.match(mine.setCookie, /SameSite=Strict/i);
  assert.equal((await phone()('join', { token })).data.error, 'invite_expired', 'il secondo telefono non entra');
  assert.equal((await mine('me')).data.name, 'Synthetic operator');
  const late = (await desk('db_pairing_create', { id: phones.own })).data;
  await pool.query("UPDATE public.team_pairings SET expires_at=now()-interval '1 second'");
  assert.equal((await phone()('join', { token: late.url.split('#c=')[1] })).status, 410);
  const again = (await desk('db_pairing_create', { id: phones.own })).data, last = (await desk('db_pairing_create', { id: phones.own })).data;
  assert.equal((await phone()('join', { code: again.code })).status, 410, 'un invito nuovo spegne quello di prima');
  const typed = await phone('Mozilla/5.0 (Linux; Android 15)')('join', { code: last.code.toLowerCase().replace('-', ' ') });
  assert.equal(typed.status, 201, 'il codice si può scrivere anche in minuscolo');
  const person = (await desk('db_team')).data.people.find(row => row.memberId === phones.own);
  assert.deepEqual(person.devices.map(device => device.label).sort(), ['Android', 'iPhone']);
});

test('dalla porta dei telefoni non si arriva alla dashboard, e da fuori non si entra', async () => {
  const base = web.bases.telefoni;
  for (const path of ['/dashboard.php', '/bridge.php', '/dashboard/view.html', '/.env', '/dashboard/api/router.php']) assert.equal((await fetch(base + path)).status, 404, path);
  assert.equal((await phone()('me')).status, 401);
  assert.equal((await phone()('agenda', null, { query: `&from=${day}&to=${day}` })).status, 401);
  assert.equal((await phone()('db_catalog')).status, 404);
  const mine = await connect(phones.own);
  assert.equal((await mine('me', null, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await mine('leave', {}, { headers: { Origin: 'http://evil.example' } })).status, 403);
  assert.equal((await mine('leave', {}, { headers: { 'X-Synk-Phone': '0' } })).status, 403);
  const outside = await new Promise((resolve, reject) => import('node:http').then(({ default: http }) => http.get(`${base}/?r=me`, { headers: { Host: 'agenda.example.com' } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject)));
  assert.equal(outside, 403, 'un nome di dominio qualsiasi non vale');
});

test('il codice da scrivere a mano si ferma dopo cinque errori, il QR no', async () => {
  const wrong = phone(), answers = [];
  while (answers.length < 7) answers.push((await wrong('join', { code: 'AAAA-AAAA' })).data.error);
  assert.ok(answers.filter(error => error === 'invite_expired').length <= 5);
  assert.equal(answers.at(-1), 'invite_wait');
  await connect(phones.own);
});

test('ognuno segna e sposta i suoi; chi sta al banco tutti', async () => {
  const mine = await connect(phones.own), theirs = await connect(phones.other), counter = await connect(phones.desk, 'Android');
  const booking = { clientId: ids.client, professionalId: ids.pro, serviceIds: [ids.service], startTime: at('10:00') };
  const saved = await mine('save', booking);
  assert.equal(saved.status, 201);
  assert.deepEqual([(await lastEvent()).kind, (await lastEvent()).source, (await lastEvent()).member_name], ['created', 'telefono', 'Synthetic operator']);
  assert.equal((await mine('save', { ...booking, professionalId: other, startTime: at('12:00') })).data.error, 'not_your_agenda');
  assert.equal((await agenda(theirs)).length, 0, 'la seconda persona non vede gli appuntamenti degli altri');
  await jobsDone();
  const [row] = await agenda(mine);
  assert.equal(row.clientPhone, '••• 2233', 'chi lavora vede solo la fine del numero');
  assert.deepEqual(Object.keys(row).filter(key => /price|calendar_id|event/i.test(key)), []);
  assert.equal((await agenda(counter))[0].clientPhone, '393331112233');
  assert.equal((await theirs('status', { id: row.id, updatedAt: row.updatedAt, status: 'cancelled' })).data.error, 'not_your_agenda');
  assert.equal((await theirs('tell', { id: row.id, kind: 'moved' })).data.error, 'not_your_agenda');
  assert.equal((await theirs('save', { ...booking, id: row.id, updatedAt: row.updatedAt, professionalId: other })).data.error, 'not_your_agenda', 'non si prende l’appuntamento di un altro');
  assert.equal((await mine('save', { ...booking, id: row.id, updatedAt: row.updatedAt, startTime: at('11:00') })).status, 200);
  assert.equal((await lastEvent()).kind, 'moved');
  await jobsDone();
  const [moved] = await agenda(counter);
  assert.equal((await counter('save', { ...booking, id: moved.id, updatedAt: moved.updatedAt, startTime: at('11:00'), professionalId: other })).status, 200);
  const passed = await lastEvent();
  assert.deepEqual([passed.kind, Number(passed.professional_id), Number(passed.previous_professional_id), passed.member_name], ['moved', other, ids.pro, 'Persona al banco']);
  assert.equal((await agenda(mine)).length, 0); assert.equal((await agenda(theirs)).length, 1);
  await jobsDone();
  assert.deepEqual((await mine('clients', null, { query: '&q=S' })).data.clients, [], 'una lettera non apre la rubrica');
  assert.equal((await mine('clients', null, { query: '&q=synt' })).data.clients[0].phone, '••• 2233');
  const catalog = (await mine('catalog')).data;
  assert.deepEqual(catalog.people.map(person => person.id), [ids.pro]); assert.equal((await counter('catalog')).data.people.length, 2);
});

test('dire sì a una richiesta tocca a chi vede tutta l’agenda', async () => {
  const id = Number((await one(`INSERT INTO public.appointments(client_id,professional_id,service_id,start_time,end_time,status) VALUES($1,$2,$3,$4,$5,'pending') RETURNING appointment_id`,
    [ids.client, ids.pro, ids.service, `${at('15:00')}:00+01:00`, `${at('15:45')}:00+01:00`])).appointment_id);
  await pool.query("INSERT INTO public.appointment_calendar(appointment_id,provider,event_id,calendar_id) VALUES($1,'gcal','ev-pending','operator@example.com')", [id]);
  assert.deepEqual([(await lastEvent()).kind, (await lastEvent()).source], ['requested', 'whatsapp'], 'senza altre indicazioni l’ha preso il bot');
  const mine = await connect(phones.own), counter = await connect(phones.desk);
  const row = (await agenda(mine)).find(item => item.id === id);
  assert.equal((await mine('status', { id, updatedAt: row.updatedAt, status: 'confirmed' })).data.error, 'approval_not_allowed');
  assert.equal((await counter('status', { id, updatedAt: row.updatedAt, status: 'confirmed' })).status, 200);
  assert.equal((await counter('tell', { id, kind: 'accepted' })).status, 200);
  assert.deepEqual(web.calls.at(-1), { path: '/api/appointments/notify', body: { id, kind: 'accepted' } });
  const log = (await desk('db_agenda_log', null, `&appointment=${id}`)).data.events;
  assert.deepEqual(log.map(event => [event.kind, event.source, event.member_name]), [['confirmed', 'telefono', 'Persona al banco'], ['requested', 'whatsapp', null]]);
});

test('le novità seguono il ruolo e nessuno legge quello che ha fatto lui', async () => {
  const counter = await connect(phones.desk), mine = await connect(phones.own);
  const kinds = async call => (await call('news')).data.news.map(item => item.kind);
  assert.ok(!(await kinds(mine)).includes('requested')); assert.ok((await kinds(mine)).includes('confirmed'));
  assert.deepEqual(await kinds(counter), ['requested'], 'il sì l’ha detto lei: non è una novità');
  assert.equal((await mine('news')).data.news.find(item => item.kind === 'moved').goneAway, true, 'sa che l’appuntamento non è più suo');
  await requestHuman(pool, '393331112233@c.us'); await requestHuman(pool, '393331112233@c.us');
  assert.deepEqual(await kinds(counter), ['person_wanted', 'requested'], 'una richiesta di parlare conta una volta');
  const before = (await counter('me')).data; assert.equal(before.unread, 2);
  await counter('seen', { id: (await counter('news')).data.news[0].id });
  assert.equal((await counter('me')).data.unread, 0);
  await desk('db_member_save', { id: phones.desk, name: 'Persona al banco', role: 'titolare' });
  await pool.query("UPDATE public.calendar_outbox SET status='attention' WHERE job_id=(SELECT max(job_id) FROM public.calendar_outbox)");
  assert.equal((await kinds(counter))[0], 'calendar_problem'); assert.ok(!(await kinds(mine)).includes('calendar_problem'));
  await desk('db_member_save', { id: phones.desk, name: 'Persona al banco', role: 'banco' });
  await pool.query("UPDATE public.calendar_outbox SET status='done'");
});

test('prima degli avvisi si controlla che il numero sia suo', async () => {
  const sent = [], send = async (to, text) => { sent.push({ to, text }); };
  botAnswer = call => (call.path === '/api/team/code' ? [200, { ok: true, minutes: 10 }] : null);
  const mine = await connect(phones.own);
  assert.equal((await mine('alerts', { phone: '333 444 5566' })).status, 200);
  assert.deepEqual(web.calls.at(-1), { path: '/api/team/code', body: { memberId: phones.own, phone: '393334445566' } }, 'chi è lo dice il telefono collegato, non la richiesta');
  assert.equal((await mine('alerts', { phone: '' })).status, 422);
  botAnswer = () => null;
  await sendTeamCode(pool, { memberId: phones.own, phone: '393334445566' }, send);
  assert.equal(sent[0].to, '393334445566@c.us');
  const code = sent[0].text.match(/\*(\d{6})\*/)[1], wrong = code === '000000' ? '111111' : '000000';
  assert.ok(!Object.values(await one('SELECT * FROM public.team_members WHERE member_id=$1', [phones.own])).includes(code));
  await assert.rejects(confirmTeamCode(pool, { memberId: phones.own, code: wrong }), { code: 'team_code_wrong' });
  await assert.rejects(confirmTeamCode(pool, { memberId: phones.other, code }), { code: 'team_code_expired' });
  await confirmTeamCode(pool, { memberId: phones.own, code });
  await assert.rejects(confirmTeamCode(pool, { memberId: phones.own, code }), { code: 'team_code_expired' });
  assert.equal((await mine('me')).data.alerts, '••• 5566');
  await assert.rejects(sendTeamCode(pool, { memberId: phones.other, phone: '393330000000', ownNumber: '393330000000' }, send), { code: 'team_phone_is_bot' });
  for (let i = 0; i < 3; i++) await sendTeamCode(pool, { memberId: phones.other, phone: '393339998877' }, send);
  await assert.rejects(sendTeamCode(pool, { memberId: phones.other, phone: '393339998877' }, send), { code: 'team_code_wait' });
  for (let i = 0; i < 5; i++) await confirmTeamCode(pool, { memberId: phones.other, code: '000000' }).catch(() => {});
  await assert.rejects(confirmTeamCode(pool, { memberId: phones.other, code: '000000' }), { code: 'team_code_expired' });
});

test('avvisi su WhatsApp: raggruppati, una volta sola, mai di notte', async () => {
  const sent = [], noon = new Date(); noon.setHours(12, 0, 0, 0);
  const tick = (send = async (to, text) => { sent.push({ to, text }); }, now = noon) => sendTeamNotices({ db: pool, send, now });
  const age = seconds => pool.query('UPDATE public.agenda_events SET happened_at=$1', [new Date(noon.getTime() - seconds * 1000)]);
  await pool.query("UPDATE public.team_members SET created_at=now()-interval '10 days'");
  assert.equal((await tick()).sent, 0, 'accendere gli avvisi non rovescia addosso il passato');
  const save = async hour => { const saved = await desk('db_appointment_save', { clientId: ids.client, professionalId: ids.pro, serviceIds: [ids.service], startTime: at(hour) }); assert.equal(saved.status, 201); await jobsDone(); return saved.data.id; };
  const first = await save('12:00'); await save('13:00');
  const row = await one('SELECT updated_at::text FROM public.appointments WHERE appointment_id=$1', [first]);
  assert.ok(row);
  await age(5);
  assert.equal((await tick()).sent, 0, 'si aspetta un attimo prima di scrivere');
  await age(60);
  const night = new Date(noon); night.setHours(23, 30);
  assert.equal((await tick(undefined, night)).sent, 0);
  const down = Object.assign(new Error('WHATSAPP_NOT_READY'), { code: 'WHATSAPP_NOT_READY' });
  assert.equal((await tick(async () => { throw down; })).sent, 0);
  assert.equal((await tick()).sent, 1, 'WhatsApp scollegato: si riprova al giro dopo');
  assert.equal(sent.length, 1); assert.equal(sent[0].to, '393334445566@c.us');
  assert.match(sent[0].text, /^synk · Novità in agenda\n• Nuovo: \*.* alle 12:00\*, Synthetic client, Synthetic treatment\n• Nuovo: \*.* alle 13:00\*/);
  assert.equal((await tick()).sent, 0, 'mai due volte');
  assert.equal((await one('SELECT count(*)::int AS n FROM public.chat_messages')).n, 0, 'non finiscono fra le conversazioni dei clienti');
  await pool.query("UPDATE public.appointments SET status='cancelled' WHERE appointment_id=$1", [first]);
  await age(60);
  assert.equal((await tick(async () => { throw Object.assign(new Error('x'), { code: 'WHATSAPP_SEND_UNCONFIRMED', outcome: 'unknown' }); })).sent, 0);
  assert.equal((await tick()).sent, 0, 'esito incerto: meglio un avviso in meno che uno doppio');
  await save('09:00'); await age(15 * 3600);
  assert.equal((await tick()).sent, 0, 'le novità vecchie restano sul telefono');
});

test('le modifiche fatte su Google si riconoscono, i messaggi cancellati spariscono anche da qui', async () => {
  const row = await one("SELECT a.appointment_id,ac.event_id,ac.calendar_id,a.start_time,a.end_time FROM public.appointments a JOIN public.appointment_calendar ac USING(appointment_id) WHERE a.status='confirmed' AND a.start_time>now() ORDER BY 1 DESC LIMIT 1");
  const shift = value => new Date(new Date(value).getTime() + 5 * 60000).toISOString();
  const client = await pool.connect();
  try { assert.equal((await applyCalendarChange(client, { eventId: row.event_id, kind: 'update', start: shift(row.start_time), end: shift(row.end_time) }, row.calendar_id)).status, 'applied'); } finally { client.release(); }
  assert.deepEqual([(await lastEvent()).kind, (await lastEvent()).source], ['moved', 'google']);
  await deleteChatData(pool, '393331112233@c.us');
  assert.equal((await one('SELECT count(*)::int AS n FROM public.agenda_events WHERE chat_id IS NOT NULL')).n, 0);
  await pool.query("INSERT INTO public.agenda_events(kind,source,happened_at) VALUES('changed','pc',now()-interval '200 days')");
  assert.deepEqual(await pruneAgendaEvents(pool), { deleted: 1 });
});

test('scollegare un telefono lo chiude subito, e chi non lavora più resta fuori', async () => {
  const mine = await connect(phones.own), theirs = await connect(phones.other);
  const devices = (await desk('db_team')).data.people.find(row => row.memberId === phones.other).devices;
  for (const device of devices) await desk('db_device_remove', { id: device.id });
  assert.equal((await theirs('me')).data.error, 'phone_not_connected');
  assert.equal((await mine('me')).status, 200);
  await pool.query('UPDATE public.professionals SET is_active=false WHERE professional_id=$1', [ids.pro]);
  assert.equal((await mine('me')).status, 401);
  assert.equal((await desk('db_pairing_create', { id: phones.own })).status, 404);
  await pool.query('UPDATE public.professionals SET is_active=true WHERE professional_id=$1', [ids.pro]);
  for (let i = 0; i < 5; i++) await connect(phones.own);
  assert.ok((await desk('db_team')).data.people.find(row => row.memberId === phones.own).devices.length <= 4);
  const last = await connect(phones.own);
  assert.equal((await last('leave', {})).status, 200); assert.equal((await last('me')).status, 401);
  assert.equal((await desk('db_member_remove', { id: phones.desk })).status, 200);
  assert.equal((await desk('db_member_remove', { id: phones.own })).status, 404, 'chi ha un’agenda si toglie dalla sua scheda');
});

test('lo schema si può rieseguire e riparte dallo stesso punto', async () => {
  const count = async () => (await one('SELECT count(*)::int AS n FROM public.agenda_events')).n, before = await count();
  const { default: fs } = await import('node:fs');
  await pool.query(fs.readFileSync(new URL('../../scripts/db/schema.sql', import.meta.url), 'utf8'));
  assert.equal(await count(), before);
});
