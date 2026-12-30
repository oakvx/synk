/** L'interfaccia vera in un browser simulato: si preme e si legge come farebbe chi sta al banco. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { buildOnboardingStatus } from '../src/services/onboarding-status.js';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const VIEW = read('dashboard/view.html');
const SCRIPTS = [...VIEW.matchAll(/<script defer src="\/([^"]+)"/g)].map(match => match[1]);
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };

const CATALOG = {
  services: [{ service_id: 1, service_name: 'Manicure <script>alert(1)</script>', default_duration_min: 30, buffer_after_min: 10, base_price: '25.00', is_active: true, synonyms: 'unghie' },
    { service_id: 2, service_name: 'Pedicure', default_duration_min: 40, buffer_after_min: 5, base_price: '30.00', is_active: true, synonyms: '' }],
  professionals: [{ professional_id: 1, full_name: 'Giulia Bianchi', is_active: true, email: 'g@example.com', days_off: '' },
    { professional_id: 2, full_name: 'Marta Verdi', is_active: true, email: 'm@example.com', days_off: '3' }],
  assignments: [{ professional_id: 1, service_id: 1, duration_min: 45 }, { professional_id: 1, service_id: 2, duration_min: 40 }, { professional_id: 2, service_id: 2, duration_min: 40 }],
};
const PLAN = { closedDates: ['2026-12-25'], hours: [1, 2, 3, 4, 5, 6, 7].map(weekday => ({ weekday, closed: weekday === 7, open: '09:00', close: '18:00', breakStart: '13:00', breakEnd: '14:00' })) };
// Martedi 15 dicembre 2026, 09:30 a Roma
const VISIT = { appointment_id: 10, client_id: 7, client_name: 'Ada <img src=x onerror=alert(1)>', client_phone: '393331112233', professional_id: 1, professional_name: 'Giulia Bianchi', service_ids: [1], service_names: 'Manicure',
  start_time: '2026-12-15T08:30:00Z', end_time: '2026-12-15T09:25:00Z', status: 'confirmed', price: '25.00', updated_at: 'v1', calendar_status: 'synced' };
const person = extra => ({ memberId: null, professionalId: 1, name: 'Giulia Bianchi', role: 'operatore', active: true, alerts: null, devices: [], ...extra });
const TEAM = { mode: 'squadra', guideDone: true, phones: { on: true, ready: true, host: '192.168.1.20:8787', publicNetwork: false }, people: [person(), person({ professionalId: 2, name: 'Marta Verdi' })] };
const checklist = () => buildOnboardingStatus({ state: { dbOnline: true, licenseStatus: 'valid', online: false }, catalog: { services: 1, professionals: 1, assignments: 1, opening_days: 5, unassigned_services: 0 } });

/** `answers` puo' sostituire ogni risposta: { status, body } oppure undefined per quella normale */
async function open(hash = '#agenda', answers = () => undefined, { now = '2026-12-15T08:00:00Z', zone = 'Europe/Rome' } = {}) {
  const dom = new JSDOM(VIEW.replaceAll('{{CSRF_TOKEN}}', 'test-csrf').replaceAll('{{VERSION}}', '9.9.9'), { url: `https://salon.example/${hash}`, runScripts: 'outside-only', pretendToBeVisual: true });
  await new Promise(resolve => dom.window.document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  const { window } = dom, { document } = window, requests = [];
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
  window.HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
  window.scrollTo = () => {};
  const context = dom.getInternalVMContext();
  vm.runInContext(`{ const Real = Date, at = Real.parse(${JSON.stringify(now)}); globalThis.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } }; }`, context);
  assert.ok(zone);
  const normal = { '/api/operations': { whatsapp: true, database: true, syncStatus: 'ok', lastSync: '2026-12-15T07:59:00Z', humanRequests: 0, backlog: [], incidents: {} }, '/api/schedule': PLAN, '/api/live': { cursor: '1.1.1', changed: false, messages: [], bookings: [] },
    '/api/absences': { absences: [], professionals: CATALOG.professionals }, '/api/chats': { chats: [] }, '/api/session/qr': { connected: false, qr: null }, '/api/onboarding': checklist(),
    '/api/settings': { settings: { salon_name: 'Salone Prova' } }, '/api/backups': { backups: [] }, '/diagnostics': { licenseStatus: 'valid', databaseReady: true }, '/api/ai': { enabled: false },
    db_team: TEAM, db_agenda_log: { events: [] }, '/api/calendar/access': { shareWith: 'synk@example.com', salon: 'ok', people: [] },
    db_catalog: CATALOG, db_appointments: { appointments: [VISIT], maintenance: false }, db_clients: { clients: [{ client_id: 7, full_name: 'Ada Po', phone: '393331112233' }] } };
  window.fetch = async (url, init = {}) => {
    const address = new URL(url, 'https://salon.example');
    const path = address.searchParams.get('path') || address.searchParams.get('route');
    const request = { path, query: address.searchParams, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers };
    requests.push(request);
    const special = answers(request);
    const answer = special || { status: 200, body: structuredClone(normal[path.split('?')[0]] || { ok: true }) };
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
  };
  for (const name of SCRIPTS) vm.runInContext(read(name), context, { filename: name });
  document.dispatchEvent(new window.Event('DOMContentLoaded'));
  await settle();
  const all = selector => [...document.querySelectorAll(selector)];
  const byText = (text, scope = document) => [...scope.querySelectorAll('button')].find(node => node.textContent.trim().startsWith(text));
  return { window, document, requests, all, byText, run: async code => { await vm.runInContext(code, context); await settle(); }, $: id => document.getElementById(id),
    async press(target) { const node = typeof target === 'string' ? byText(target) : target; assert.ok(node, `manca il pulsante ${target}`); assert.equal(node.disabled, false, `spento: ${node.textContent}`); node.click(); await settle(); },
    async submit(form, times = 1) { for (let i = 0; i < times; i++) form.dispatchEvent(new window.SubmitEvent('submit', { cancelable: true, submitter: form.querySelector('[type=submit]') })); await settle(); },
    set(node, value, event = 'change') { node.value = value; node.dispatchEvent(new window.Event(event, { bubbles: true })); },
    close: () => window.close() };
}
const withPage = (...args) => async (work) => { const page = await open(...args); try { await work(page); } finally { page.close(); } };

test('agenda: una colonna per persona, appuntamento all’altezza giusta, nomi mai interpretati come HTML', () => withPage()(async page => {
  assert.equal(page.$('agendaTitle').textContent.trim(), 'Martedì 15 dicembre');
  assert.deepEqual(page.all('.day-heads h2').map(node => node.textContent), ['Giulia Bianchi', 'Marta Verdi']);
  const [booking] = page.all('.slip');
  assert.equal(booking.parentElement, page.all('.day-column')[0]);
  assert.equal(booking.style.getPropertyValue('--at'), '0.5', 'mezz’ora dopo l’apertura');
  assert.match(booking.textContent, /Ada <img.*09:30 Manicure/);
  assert.equal(page.document.querySelector('main img, main script'), null);
  assert.equal(page.all('script:not([src]), [style*="javascript"]').length, 0);
  assert.equal(page.window.localStorage.length, 0);
}));

test('agenda: chiusure, giorni liberi e appuntamenti annullati', () => withPage('#agenda', ({ path }) => path === 'db_appointments' ? { status: 200, body: { maintenance: false, appointments: [VISIT, { ...VISIT, appointment_id: 11, status: 'cancelled' }] } } : undefined)(async page => {
  assert.equal(page.all('.slip').length, 1, 'gli annullati non occupano spazio');
  await page.press(page.all('.week-day')[2]);
  assert.match(page.all('.day-column')[1].textContent, /Giorno libero/);
  await page.press(page.all('.week-day')[6]);
  assert.match(page.$('agendaBody').textContent, /Siete chiusi[\s\S]*domenica è giorno di chiusura/);
}));

test('agenda: se il database non risponde non restano appuntamenti vecchi sullo schermo', async () => {
  let broken = false;
  await withPage('#agenda', ({ path }) => (path === 'db_appointments' && broken ? { status: 503, body: { error: 'operation_unavailable' } } : undefined))(async page => {
    assert.equal(page.all('.slip').length, 1);
    broken = true;
    await page.press('Oggi').catch(() => {});
    page.$('weekForward').click(); await settle();
    assert.equal(page.all('.slip').length, 0);
    assert.match(page.$('agendaBody').textContent, /Non mostro dati vecchi/);
    assert.match(page.$('toast').textContent, /database non risponde/);
  });
});

test('nuovo appuntamento: durata personale e pausa, prezzo, solo chi sa fare tutto', () => withPage()(async page => {
  await page.press('Segna');
  await page.press(page.document.querySelector('#bookingResults .row'));
  assert.match(page.$('bookingClient').textContent, /Ada Po 333 111 2233/);
  page.set(page.$('bookingPro'), '1');
  for (const box of page.all('#bookingServices input')) { box.checked = true; box.dispatchEvent(new page.window.Event('change')); }
  page.set(page.$('bookingTime'), '10:00', 'input');
  assert.equal(page.$('bookingTotal').textContent.replace(/\s/g, ' '), 'Dura 1 h 40 min, finisce alle 11:40, 55 €');
  assert.equal([...page.$('bookingPro').options].find(option => option.value === '2').disabled, true, 'Marta non fa la manicure');
  assert.equal(page.$('bookingServices').querySelector('script'), null);
}));

async function fillBooking(page) {
  await page.press('Segna');
  await page.press(page.document.querySelector('#bookingResults .row'));
  page.set(page.$('bookingPro'), '1');
  const [box] = page.all('#bookingServices input'); box.checked = true; box.dispatchEvent(new page.window.Event('change'));
  page.$('bookingDay').value = '2026-12-16'; page.$('bookingTime').value = '09:30';
}
test('salvataggio rifiutato: il modulo resta aperto e si legge il perché', () => withPage('#agenda', ({ path }) => (path === 'db_appointment_save' ? { status: 503, body: { error: 'calendar_unavailable' } } : undefined))(async page => {
  await fillBooking(page);
  await page.submit(page.$('bookingForm'));
  assert.equal(page.$('sheet').open, true);
  assert.match(page.$('sheetError').textContent, /non ho salvato nulla/, 'l’errore si legge nel modulo, non dietro');
}));
test('doppio clic su Segna: una sola richiesta, poi si torna al giorno prenotato', () => withPage('#agenda', ({ path }) => (path === 'db_appointment_save' ? { status: 201, body: { id: 12, calendarStatus: 'pending' } } : undefined))(async page => {
  await fillBooking(page);
  await page.submit(page.$('bookingForm'), 2);
  const saves = page.requests.filter(request => request.path === 'db_appointment_save');
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0].body, { clientId: 7, professionalId: 1, serviceIds: [1], startTime: '2026-12-16T09:30' });
  assert.equal(saves[0].headers['X-CSRF-Token'], 'test-csrf');
  assert.equal(page.$('sheet').open, false);
  assert.equal(page.$('agendaTitle').textContent.trim(), 'Mercoledì 16 dicembre');
}));
test('cliente nuovo con un numero già noto: si sceglie quello che c’è', () => withPage('#agenda', ({ path }) => (path === 'db_client_create' ? { status: 409, body: { error: 'client_phone_exists', client: { id: 7, name: 'Ada Po' } } } : undefined))(async page => {
  await page.press('Segna');
  await page.press(page.byText('Nuovo cliente', page.$('bookingResults')));
  page.$('newClientName').value = 'Ada'; page.$('newClientPhone').value = '333 111 2233';
  await page.press('Aggiungi cliente');
  assert.match(page.$('bookingClient').textContent, /Ada Po/);
  assert.match(page.$('toast').textContent, /già di Ada Po/);
}));

test('disdire chiede conferma con parole chiare e manda la versione letta', () => withPage()(async page => {
  await page.press(page.all('.slip')[0]);
  assert.match(page.$('sheet').textContent, /Martedì 15 dicembre, 09:30–10:25 \(55 min\)/);
  await page.press('Disdici');
  assert.equal(page.requests.some(request => request.path === 'db_appointment_cancel'), false);
  await page.press(page.byText('Disdici senza avvisare', page.$('sheet')));
  assert.equal(page.requests.some(request => request.path === '/api/appointments/notify'), false);
  assert.deepEqual(page.requests.find(request => request.path === 'db_appointment_cancel').body, { id: 10, updatedAt: 'v1', status: 'cancelled' });
}));
test('finché Google Calendar non ha confermato, l’appuntamento non si tocca', () => withPage('#agenda', ({ path }) => (path === 'db_appointments' ? { status: 200, body: { maintenance: false, appointments: [{ ...VISIT, calendar_status: 'pending' }] } } : undefined))(async page => {
  await page.press(page.all('.slip')[0]);
  assert.equal(page.byText('Sposta o modifica', page.$('sheet')).disabled, true);
  assert.match(page.$('sheet').textContent, /fra qualche secondo potrai modificarlo/);
}));

const CHAT = { chatId: '393331112233@c.us', clientName: 'Ada Po', paused: true, wantsHuman: true, preview: '*Ciao*, posso parlare con qualcuno?', lastActiveAt: '2026-12-15T07:50:00Z' };
const chatAnswers = extra => request => extra?.(request) || (request.path === '/api/chats' ? { status: 200, body: { chats: [CHAT] } } :
  request.path.startsWith('/api/messages') ? { status: 200, body: { messages: [{ direction: 'in', body: 'Posso *parlare* con <b>qualcuno</b>?', at: '2026-12-15T07:50:00Z' }] } } : undefined);
test('messaggi: chi chiede di una persona si vede, il testo resta testo', () => withPage('#messaggi', chatAnswers())(async page => {
  assert.match(page.$('chatList').textContent, /Ada Po.*Ciao, posso.*Chiede di te/);
  await page.press(page.document.querySelector('#chatList .row'));
  assert.equal(page.document.querySelector('.bubble p').textContent, 'Posso parlare con <b>qualcuno</b>?');
  assert.equal(page.document.querySelector('.bubble b'), null);
  assert.ok(page.byText('Riattiva il bot'));
}));
test('messaggi: invio incerto, il testo resta lì e non si rimanda da solo', () => withPage('#messaggi', chatAnswers(({ path }) => (path === '/api/send' ? { status: 502, body: { error: 'delivery_unknown' } } : undefined)))(async page => {
  await page.press(page.document.querySelector('#chatList .row'));
  page.$('chatText').value = 'Arrivo subito';
  await page.submit(page.$('chatForm'), 2);
  assert.equal(page.requests.filter(request => request.path === '/api/send').length, 1);
  assert.equal(page.$('chatText').value, 'Arrivo subito');
  assert.match(page.$('toast').textContent, /Controlla su WhatsApp prima di rimandarlo/);
}));

test('WhatsApp scollegato: si vede nell’isola, porta alle impostazioni e l’agenda funziona', () => withPage('#agenda', ({ path }) => (path === '/api/operations' ? { status: 200, body: { whatsapp: false, humanRequests: 2, syncStatus: 'ok', backlog: [], incidents: {} } } : undefined))(async page => {
  assert.match(page.$('islandNext').textContent, /WhatsApp scollegato/);
  assert.equal(page.$('navMessages').textContent, '2');
  assert.equal(page.all('.slip').length, 1);
  await page.press(page.$('islandNext'));
  assert.equal(page.window.location.hash, '#impostazioni');
}));

test('primi passi: solo controlli misurati, e una lettura fallita toglie anche il verde di prima', async () => {
  let broken = false;
  await withPage('#impostazioni', ({ path }) => (path === '/api/onboarding' && broken ? { status: 503, body: { error: 'onboarding_unavailable' } } : undefined))(async page => {
    assert.equal(page.$('onboardingSummary').textContent, '3 di 6');
    assert.equal(page.$('onboardingList').children.length, 6);
    broken = true;
    await page.press('Ricontrolla');
    assert.equal(page.$('onboardingProgress').value, 0);
    assert.match(page.$('onboardingSummary').textContent, /non disponibili/);
    assert.equal(page.$('onboardingList').children.length, 0);
  });
});
test('primi passi: testo del server non diventa HTML né un indirizzo arbitrario', async () => {
  const report = checklist(); Object.assign(report.steps[3], { title: '<img src=x onerror=alert(1)>', page: 'javascript:alert(1)' });
  await withPage('#impostazioni', ({ path }) => (path === '/api/onboarding' ? { status: 200, body: report } : undefined))(async page => {
    assert.equal(page.$('onboardingList').querySelector('img'), null);
    assert.equal(page.$('onboardingActions').children.length, 0);
  });
});
test('QR: si mostra solo un’immagine PNG incorporata', async () => {
  for (const [qr, shown] of [['data:image/png;base64,AAAA', true], ['https://evil.example/qr.png', false], ['data:image/svg+xml;base64,AAAA', false]]) {
    await withPage('#impostazioni', ({ path }) => (path === '/api/session/qr' ? { status: 200, body: { connected: false, qr } } : undefined))(async page => {
      assert.equal(Boolean(page.document.querySelector('#whatsappPanel img')), shown);
    });
  }
});
test('impostazioni: si salva solo ciò che è cambiato', () => withPage('#impostazioni')(async page => {
  assert.equal(page.$('settingsForm').elements.salon_name.value, 'Salone Prova');
  page.$('settingsForm').elements.salon_address.value = ' Via Roma 1 ';
  await page.submit(page.$('settingsForm'));
  assert.deepEqual(page.requests.filter(request => request.method === 'PUT').map(request => request.body), [{ key: 'salon_address', value: 'Via Roma 1' }]);
}));

const row = extra => ({ ...VISIT, client_name: 'Ada Po', ...extra });
const agendaWith = (rows, extra) => request => extra?.(request) || (request.path === 'db_appointments' ? { status: 200, body: { maintenance: false, appointments: typeof rows === 'function' ? rows() : rows } } : undefined);

test('spillone: conta i lavori passati, non chi non è venuto né chi aspetta una risposta', () => withPage('#agenda', agendaWith([
  row({ appointment_id: 1, start_time: '2026-12-15T08:00:00Z', end_time: '2026-12-15T08:30:00Z' }), row({ appointment_id: 2, start_time: '2026-12-15T08:30:00Z', end_time: '2026-12-15T09:00:00Z', status: 'no_show' }),
  row({ appointment_id: 3, start_time: '2026-12-15T14:00:00Z', end_time: '2026-12-15T15:00:00Z' }), row({ appointment_id: 4, start_time: '2026-12-15T16:00:00Z', end_time: '2026-12-15T17:00:00Z', status: 'pending' })]), { now: '2026-12-15T10:00:00Z' })(async page => {
  assert.equal(page.$('agendaCount').textContent, '1 fatto, 2 da fareUno giallo aspetta un tuo sì');
  assert.equal(page.all('#spike polygon').length, 1);
  assert.deepEqual(page.all('.slip').map(node => node.className.replace('slip', '').trim()), ['is-short is-over', 'is-short is-over is-missed', '', 'is-ask']);
  assert.equal(page.$('islandNext').textContent, '15:00 Ada');
}));

test('richiesta gialla: prima si conferma in agenda, poi parte il messaggio', () => withPage('#agenda', agendaWith([row({ status: 'pending' })]))(async page => {
  await page.press(page.document.querySelector('.slip'));
  await page.press(page.byText('Va bene', page.$('sheet')));
  const sent = page.requests.filter(request => request.method === 'POST').map(request => [request.path, request.body]);
  assert.deepEqual(sent, [['db_appointment_cancel', { id: 10, updatedAt: 'v1', status: 'confirmed' }], ['/api/appointments/notify', { id: 10, kind: 'accepted' }]]);
  assert.match(page.$('toast').textContent, /Confermato\. Ada riceve un messaggio/);
}));
test('disdetta con avviso: se WhatsApp non va, si dice che è salvata ma che manca il messaggio', () => withPage('#agenda', agendaWith([row()], ({ path }) => (path === '/api/appointments/notify' ? { status: 503, body: { error: 'client_not_ready' } } : undefined)))(async page => {
  await page.press(page.document.querySelector('.slip'));
  await page.press(page.byText('Disdici', page.$('sheet')));
  await page.press(page.byText('Disdici e avvisa', page.$('sheet')));
  assert.match(page.$('toast').textContent, /Disdetto\. Il messaggio però non è partito\. WhatsApp non è collegato/);
}));
test('spostare un appuntamento chiede se avvisare, senza farlo da solo', () => withPage('#agenda', agendaWith([row()], ({ path }) => (path === 'db_appointment_save' ? { status: 200, body: { id: 10 } } : undefined)))(async page => {
  await page.press(page.document.querySelector('.slip'));
  await page.press(page.byText('Sposta o modifica', page.$('sheet')));
  page.$('bookingTime').value = '11:00';
  await page.submit(page.$('bookingForm'));
  assert.match(page.$('sheet').textContent, /Ada Po non sa ancora del nuovo orario: martedì 15 dicembre alle 11:00/);
  assert.equal(page.requests.some(request => request.path === '/api/appointments/notify'), false);
  await page.press(page.byText('Avvisa', page.$('sheet')));
  assert.deepEqual(page.requests.find(request => request.path === '/api/appointments/notify').body, { id: 10, kind: 'moved' });
}));

test('isola: il messaggio in arrivo si legge come testo, e toccandolo si apre la chat', () => withPage('#agenda', ({ path }) => (path.startsWith('/api/live') && path.includes('after') ? { status: 200, body: { cursor: '2.1.1', changed: false, bookings: [],
  messages: [{ id: 2, chatId: '393331112233@c.us', clientName: null, direction: 'in', body: 'riesci *oggi*? <img src=x>', at: '2026-12-15T08:00:00Z' }] } } : undefined))(async page => {
  await page.run('liveTick()');
  assert.equal(page.$('talkText').textContent, 'riesci oggi? <img src=x>');
  assert.equal(page.$('talkText').querySelector('img'), null);
  assert.equal(page.$('talkWho').textContent, '333 111 2233');
  assert.equal(page.document.querySelector('.layer.is-on').dataset.layer, 'talk');
  await page.press(page.$('islandTalk'));
  assert.equal(page.window.location.hash, '#messaggi/393331112233');
}));
test('isola: prenotazione nuova annunciata, richiesta da approvare con i suoi pulsanti', async () => {
  for (const [status, layer, text] of [['confirmed', 'done', /Ada Po, oggi alle 09:30/], ['pending', 'ask', /Ada Po.*Chiede oggi alle 09:30: Manicure con Giulia Bianchi.*Va bene.*Non posso.*Dopo/]]) {
    await withPage('#agenda', agendaWith([row({ status })], ({ path }) => (path.startsWith('/api/live') && path.includes('after') ? { status: 200, body: { cursor: '1.10.2', changed: true, messages: [],
      bookings: [{ id: 10, clientName: 'Ada Po', professionalName: 'Giulia Bianchi', serviceNames: 'Manicure', startTime: VISIT.start_time, endTime: VISIT.end_time, status, at: VISIT.start_time }] } } : undefined)))(async page => {
      await page.run('liveTick()');
      const on = page.document.querySelector('.layer.is-on');
      assert.equal(on.dataset.layer, layer);
      assert.match(on.textContent, text);
    });
  }
});

// ---- squadra, telefoni, prima volta ----
const teamWith = (team, more = () => undefined) => request => more(request) || (request.path === 'db_team' ? { status: 200, body: { ...TEAM, ...team } } : undefined);
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('squadra: per ogni persona i telefoni, gli avvisi e chi ha fatto cosa, sempre come testo', () => withPage('#attivita/squadra', teamWith({ people: [person({ memberId: 4, alerts: '••• 5566', devices: [{ id: 9, label: 'iPhone', lastSeen: '2026-12-15T07:30:00Z', moved: false }, { id: 8, label: 'Android', lastSeen: '2026-12-10T07:30:00Z', moved: true }] }),
  person({ memberId: 5, professionalId: null, name: 'Rita <b>banco</b>', role: 'banco' })] }, ({ path }) => (path === 'db_agenda_log' ? { status: 200, body: { events: [{ event_id: 1, happened_at: '2026-12-15T07:50:00Z', kind: 'moved', source: 'telefono', member_name: 'Marta Verdi', client_name: 'Ada <i>Po</i>', start_time: '2026-12-16T09:00:00Z', previous_start_time: '2026-12-15T09:00:00Z' }] } } : undefined)))(async page => {
  const [first, desk] = page.all('.person');
  assert.match(first.textContent, /iPhoneScollegaAperto oggi alle 08:30/);
  assert.match(first.textContent, /Il computer ha cambiato indirizzo/);
  assert.match(first.textContent, /Al numero ••• 5566/);
  assert.match(desk.textContent, /Rita <b>banco<\/b>Non ha un’agenda sua/);
  assert.match(page.$('businessBody').textContent, /Ada <i>Po<\/i>, mer 16 dic alle 10:00oggi alle 08:50Spostato da Marta Verdi, dal telefono: era mar 15 dic alle 10:00/);
  assert.equal(page.document.querySelector('#businessBody b, #businessBody i'), null);
  await page.press(page.byText('Scollega', first)); await page.press(page.byText('Scollega', page.$('sheet')));
  assert.deepEqual(page.requests.find(request => request.path === 'db_device_remove').body, { id: 9 });
}));

test('collegare un telefono: due passi, codice personale, il Wi‑Fi non esce dalla pagina', () => withPage('#attivita/squadra', teamWith({}, ({ path, body }) => (path === 'db_member_save' ? { status: 200, body: { id: 4 } } : path === 'db_pairing_create' ? { status: 201, body: { url: 'http://192.168.1.20:8787/#c=' + 'a'.repeat(32), address: 'http://192.168.1.20:8787', code: 'ABCD-2345', expiresAt: '2026-12-15T08:10:00Z', minutes: 10 } } :
  path === '/api/qr' ? { status: 200, body: { qr: body.text.startsWith('WIFI') ? PNG : PNG } } : undefined)))(async page => {
  await page.press(page.byText('Collega un telefono', page.all('.person')[0]));
  assert.deepEqual(page.requests.find(request => request.path === 'db_member_save').body, { professionalId: 1 }, 'aprire il QR non cambia il ruolo');
  assert.deepEqual(page.requests.find(request => request.path === 'db_pairing_create').body, { id: 4 });
  assert.match(page.$('sheet').textContent, /Entra nel Wi‑Fi.*Inquadra il codice.*ABCD-2345.*Vale 10 minuti e per un telefono solo/);
  await page.press(page.byText('Fai un QR anche del Wi‑Fi'));
  page.$('wifiName').value = 'Rete; "nostra"'; page.$('wifiPassword').value = 'a\\b:c';
  await page.submit(page.$('sheet').querySelector('form'));
  assert.equal(page.requests.filter(request => request.path === '/api/qr').at(-1).body.text, 'WIFI:T:WPA;S:Rete\\; \\"nostra\\";P:a\\\\b\\:c;;');
  assert.equal(page.$('sheet').querySelectorAll('img').length, 2);
  assert.equal(page.window.localStorage.length, 0, 'la password del Wi‑Fi non si salva');
}));

test('telefoni ancora chiusi: si spiega come aprirli, senza creare inviti', () => withPage('#attivita/squadra', teamWith({ phones: { on: false, ready: false, host: '', publicNetwork: false } }))(async page => {
  await page.press(page.byText('Collega un telefono', page.all('.person')[0]));
  assert.match(page.$('sheet').textContent, /INSTALLA_SYNK.*Apri ai telefoni/);
  assert.equal(page.requests.some(request => request.path === 'db_pairing_create'), false);
}));

test('prima volta: si apre la guida, i calendari si controllano uno per uno e si esce quando si vuole', () => withPage('', teamWith({ guideDone: false, mode: null }, ({ path }) => (path === '/api/calendar/access' ? { status: 200, body: { shareWith: 'synk@example.com', salon: 'ok',
  people: [{ professionalId: 1, name: 'Giulia Bianchi', calendar: 'g@example.com', access: 'ok' }, { professionalId: 2, name: 'Marta Verdi', calendar: 'm@example.com', access: 'missing' }] } } : undefined)))(async page => {
  assert.equal(page.window.location.hash, '#inizio');
  assert.match(page.$('startCalendars').textContent, /synk@example.com.*Giulia BianchiA posto.*Marta VerdiNon condiviso/);
  await page.press(page.byText('Siamo in più', page.$('startTeam')));
  assert.deepEqual(page.requests.find(request => request.path === 'db_start_save').body, { mode: 'squadra' });
  await page.press(page.$('startDone'));
  assert.deepEqual(page.requests.filter(request => request.path === 'db_start_save').at(-1).body, { done: true });
  assert.equal(page.window.location.hash, '#agenda');
}));

test('chi aggiorna riceve una domanda sola, nell’isola, e la risposta resta', () => withPage('', teamWith({ mode: null }))(async page => {
  assert.match(page.$('islandAsk').textContent, /Lavorate in più di uno/);
  await page.press(page.byText('Lavoro da solo', page.$('islandAsk')));
  assert.deepEqual(page.requests.find(request => request.path === 'db_start_save').body, { mode: 'solo' });
}));

const rate = { from: '2026-10-20', to: '2026-12-14', hours: [9, 13, 14], days: [{ weekday: 1, cells: [100, null, 12] }, { weekday: 2, cells: [45, null, 0] }], fullest: { weekday: 1, half: 'mattina', percent: 100 }, emptiest: { weekday: 2, half: 'pomeriggio', percent: 0 } };
const NUMBERS = { month: '2026-12', current: true, first: '2026-03', now: { kept: 1204, cancelled: 1, missed: 2, clients: 900, fresh: 1, value: 75.5, unpriced: 1, ahead: 6 }, before: { month: '2026-11', kept: 1210, cancelled: 3, missed: 1, clients: 880, fresh: 20 },
  months: [{ month: '2026-11', kept: 1300, cancelled: 3, missed: 1 }, { month: '2026-12', kept: 1204, cancelled: 1, missed: 2 }], services: [...Array(9)].map((_, i) => ({ name: i ? `Servizio ${i}` : 'Taglio <img src=x>', count: 9 - i })), fill: rate };
const numeri = (body, status = 200) => ({ path }) => (path.startsWith('/api/analytics') ? { status, body: typeof body === 'function' ? body(path) : structuredClone(body) } : undefined);

test('numeri: il mese, il confronto alla stessa data, i servizi e il momento da riempire', () => withPage('#numeri', numeri(NUMBERS))(async page => {
  assert.equal(page.requests.find(({ path }) => path.startsWith('/api/analytics')).path, '/api/analytics?month=2026-12');
  assert.equal(page.document.querySelector('[data-page="numeri"]').getAttribute('aria-current'), 'page');
  assert.deepEqual(page.all('.tile .figure').map(node => node.textContent), ['1204', '1', '2', '900']);
  const [kept, cancelled, missed, clients] = page.all('.tile').map(node => node.textContent);
  assert.match(kept, /6 in meno di novembre, alla stessa data\.6 altri già segnati da qui a fine mese/);
  assert.match(cancelled, /Su 1207 segnati\.A novembre erano 3/); assert.match(missed, /A novembre era 1\./);
  assert.match(clients, /1 nuovo, 899 già venuti prima/); assert.doesNotMatch(clients, /synk conta da/);
  assert.match(page.$('numbersBody').textContent, /più pieno è lunedì mattina, al 100%. Quello da riempire è martedì pomeriggio, al 0%/);
  assert.match(page.$('numbersBody').textContent, /circa 76\s€Non è l’incasso.*1 appuntamento non ha un prezzo e resta fuori/);
  assert.equal(page.document.querySelector('#numbersBody img'), null, 'un nome non diventa codice');
  assert.match(page.$('numbersBody').textContent, /E altri 2 servizi/);
  assert.deepEqual(page.all('.heat tbody tr:nth-child(2) td').map(node => node.textContent), ['chiuso', 'chiuso']);
  assert.equal(page.document.querySelector('.heat tbody td').textContent, '100%', 'il numero c’è anche senza passarci sopra');
}));

test('numeri: si cambia mese dal grafico e dalle frecce, mai nel futuro né prima dell’inizio', () => withPage('#numeri', numeri(path => ({ ...NUMBERS, month: path.slice(-7), current: path.endsWith('2026-12'), first: '2026-11' })))(async page => {
  const [back, forward] = page.all('#numbersMonth button');
  assert.deepEqual([back.disabled, forward.disabled], [false, true]);
  await page.press(page.all('.column')[0]);
  page.window.dispatchEvent(new page.window.Event('hashchange')); await settle();
  assert.equal(page.window.location.hash, '#numeri/2026-11');
  assert.equal(page.document.querySelector('#numbersMonth strong').textContent, 'Novembre 2026');
  assert.deepEqual(page.all('#numbersMonth button').map(node => node.disabled), [true, false]);
  assert.equal(page.document.querySelector('.column[aria-pressed="true"]').getAttribute('aria-label'), 'Novembre 2026: 1300 appuntamenti, 3 disdetti, 1 non venuto');
  assert.doesNotMatch(page.document.querySelector('.tile').textContent, /stessa data|da qui a fine mese/);
}));

test('numeri: un indirizzo scritto male o nel futuro apre il mese in corso', async () => {
  for (const hash of ['#numeri/2027-05', '#numeri/2026-13', "#numeri/2026-12'"]) await withPage(hash, numeri(NUMBERS))(async page => {
    assert.equal(page.requests.find(({ path }) => path.startsWith('/api/analytics')).path, '/api/analytics?month=2026-12', hash);
  });
});

test('numeri: all’inizio lo dice, e se il database non risponde non restano numeri vecchi', async () => {
  await withPage('#numeri', numeri({ month: '2026-12', current: true, first: null }))(async page => assert.match(page.$('numbersBody').textContent, /cominciano dal primo appuntamento/));
  await withPage('#numeri', numeri({ ...NUMBERS, first: '2026-12', months: NUMBERS.months.slice(1), before: { ...NUMBERS.before, kept: 0 }, services: [], fill: null, now: { ...NUMBERS.now, kept: 1, clients: 1, fresh: 1, unpriced: 1 } }))(async page => {
    const text = page.$('numbersBody').textContent;
    assert.match(text, /Tutti nuovi\.synk conta da dicembre 2026/); assert.match(text, /Dal mese prossimo/); assert.match(text, /Servono almeno un giorno/); assert.doesNotMatch(text, /novembre|incasso/);
  });
  let broken = false;
  await withPage('#numeri', request => numeri(broken ? { error: 'analytics_unavailable' } : NUMBERS, broken ? 503 : 200)(request))(async page => {
    assert.ok(page.all('.tile').length); broken = true;
    await page.run('showPage("numeri/2026-11")');
    assert.equal(page.all('.tile').length, 0); assert.match(page.$('pageError').textContent, /Non riesco a contare adesso/); assert.equal(page.$('numbersBody').hasAttribute('aria-busy'), false);
  });
});

test('numeri: le percentuali si accendono con un pulsante e il cartellino si apre passandoci sopra', () => withPage('#numeri', numeri(NUMBERS))(async page => {
  await page.press('Mostra le percentuali');
  assert.ok(page.document.querySelector('.heat.show-values')); assert.ok(page.byText('Nascondi le percentuali'));
  page.document.querySelector('.heat td[data-tip]').dispatchEvent(new page.window.Event('pointerover', { bubbles: true }));
  assert.equal(page.$('tip').hidden, false); assert.equal(page.$('tip').textContent, 'pieno al 100%Lunedì dalle 9 alle 10');
  page.document.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Escape' })); assert.equal(page.$('tip').hidden, true);
}));
