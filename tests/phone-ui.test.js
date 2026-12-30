/** La pagina del telefono in un browser simulato: ingresso, agenda, novita', avvisi. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const VIEW = read('dashboard/phone.html');
const SCRIPTS = [...VIEW.matchAll(/<script defer src="\/([^"]+)"/g)].map(match => match[1]);
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
const NOW = '2026-12-15T08:00:00Z'; // martedi, 09:00 a Roma
const ME = { name: 'Marta Verdi', role: 'operatore', professionalId: 2, salon: 'Officina Prova', alerts: null, unread: 2, stamp: '1.1' };
const ROW = { id: 10, updatedAt: 'v1', clientId: 7, clientName: 'Ada <img src=x onerror=alert(1)>', clientPhone: '••• 2233', professionalId: 2, professionalName: 'Marta Verdi', serviceIds: [1], services: 'Tagliando', start: '2026-12-15T09:00:00Z', end: '2026-12-15T10:00:00Z', status: 'confirmed', google: 'synced' };
const CATALOG = { services: [{ id: 1, name: 'Tagliando' }, { id: 2, name: 'Freni' }], people: [{ id: 2, name: 'Marta Verdi' }], skills: [{ professionalId: 2, serviceId: 1, minutes: 60 }, { professionalId: 2, serviceId: 2, minutes: 45 }] };
const NEWS = { seen: 3, news: [{ id: 5, kind: 'moved', goneAway: true, source: 'telefono', by: 'Luca Berti', at: '2026-12-15T07:50:00Z', appointmentId: 11, start: '2026-12-16T09:00:00Z', previousStart: '2026-12-15T13:00:00Z', clientName: 'Zoe Mancini', professionalName: 'Luca Berti' },
  { id: 3, kind: 'created', source: 'whatsapp', at: '2026-12-14T07:50:00Z', appointmentId: 10, start: '2026-12-15T09:00:00Z', clientName: 'Ada <i>Po</i>', professionalName: 'Marta Verdi' }] };

async function open(hash = '', answers = () => undefined) {
  const dom = new JSDOM(VIEW.replaceAll('{{VERSION}}', '9.9.9'), { url: `http://192.168.1.20:8787/${hash}`, runScripts: 'outside-only', pretendToBeVisual: true });
  await new Promise(resolve => dom.window.document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  const { window } = dom, { document } = window, requests = [];
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
  window.HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
  window.scrollTo = () => {};
  const context = dom.getInternalVMContext();
  vm.runInContext(`{ const Real = Date, at = Real.parse(${JSON.stringify(NOW)}); globalThis.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } }; }`, context);
  const normal = { me: ME, join: ME, agenda: { appointments: [ROW], maintenance: false }, catalog: CATALOG, clients: { clients: [{ id: 7, name: 'Ada Po', phone: '••• 2233' }] }, news: NEWS };
  window.fetch = async (url, init = {}) => {
    const address = new URL(url, window.location.href), request = { route: address.searchParams.get('r'), query: address.searchParams, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers };
    requests.push(request);
    const answer = answers(request) || { status: 200, body: structuredClone(normal[request.route] || { ok: true }) };
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
  };
  for (const name of SCRIPTS) vm.runInContext(read(name), context, { filename: name });
  document.dispatchEvent(new window.Event('DOMContentLoaded'));
  await settle();
  const all = selector => [...document.querySelectorAll(selector)], $ = id => document.getElementById(id);
  const byText = (text, scope = document) => [...scope.querySelectorAll('button')].find(node => node.textContent.trim().startsWith(text));
  return { window, document, requests, all, byText, $, sent: route => requests.filter(request => request.route === route && request.method === 'POST'),
    async press(target) { const node = typeof target === 'string' ? byText(target) : target; assert.ok(node, `manca ${target}`); assert.equal(node.disabled, false, `spento: ${node.textContent}`); node.click(); await settle(); },
    async submit(form) { form.dispatchEvent(new window.SubmitEvent('submit', { cancelable: true, submitter: form.querySelector('[type=submit]') })); await settle(); },
    async go(page) { window.location.hash = page; await new Promise(resolve => setTimeout(resolve, 5)); await settle(); }, close: () => window.close() };
}
const withPhone = (...args) => async work => { const page = await open(...args); try { await work(page); } finally { page.close(); } };

test('il QR fa entrare e sparisce subito dall’indirizzo', () => withPhone(`#c=${'a'.repeat(32)}`)(async page => {
  assert.deepEqual(page.sent('join')[0].body, { token: 'a'.repeat(32) });
  assert.equal(page.window.location.href, 'http://192.168.1.20:8787/');
  assert.match(page.$('page').textContent, /Ciao MartaVedi la tua agenda/);
  await page.press('Apri l’agenda');
  assert.equal(page.all('.phone-line').length, 1);
}));

test('telefono non collegato: codice a mano, e un invito scaduto si spiega', () => withPhone('', ({ route }) => (route === 'me' ? { status: 401, body: { error: 'phone_not_connected' } } : route === 'join' ? { status: 410, body: { error: 'invite_expired' } } : undefined))(async page => {
  assert.match(page.$('page').textContent, /Collega il telefono/);
  assert.equal(page.$('island').hidden, true);
  page.$('doorCode').value = 'abcd 2345';
  await page.submit(page.document.querySelector('form'));
  assert.deepEqual(page.sent('join')[0].body, { code: 'abcd 2345' });
  assert.match(page.document.querySelector('.error').textContent, /Questo invito non vale più/);
}));

test('agenda: il nome resta testo, chi lavora non vede prezzi né numeri interi', () => withPhone()(async page => {
  assert.match(page.all('.slip')[0].textContent, /Ada <img/);
  assert.equal(page.document.querySelector('#page img'), null);
  assert.equal(page.all('.phone-who').length, 0, 'con la propria agenda non c’è da scegliere di chi');
  assert.equal(page.requests.find(request => request.route === 'agenda').query.get('from'), '2026-12-14');
  assert.ok(page.requests.every(request => request.headers['X-Synk-Phone'] === '1'));
  await page.press(page.all('.slip')[0]);
  assert.match(page.$('sheet').textContent, /••• 2233/);
  assert.equal(page.$('sheet').querySelector('a[href^="tel:"]'), null);
}));

test('spostare: si salva la versione letta e poi si chiede se avvisare', () => withPhone('', ({ route }) => (route === 'save' ? { status: 200, body: { id: 10 } } : undefined))(async page => {
  await page.press(page.all('.slip')[0]); await page.press('Sposta o modifica');
  page.$('formTime').value = '11:30';
  await page.submit(page.$('sheet').querySelector('form'));
  assert.deepEqual(page.sent('save')[0].body, { id: 10, updatedAt: 'v1', clientId: 7, professionalId: 2, serviceIds: [1], startTime: '2026-12-15T11:30' });
  assert.match(page.$('sheet').textContent, /Avviso su WhatsApp/); assert.equal(page.sent('tell').length, 0);
  await page.press('Avvisa');
  assert.deepEqual(page.sent('tell')[0].body, { id: 10, kind: 'moved' });
}));

test('richiesta gialla: risponde solo chi vede tutta l’agenda', async () => {
  const answers = role => ({ route }) => (route === 'me' ? { status: 200, body: { ...ME, role } } : route === 'agenda' ? { status: 200, body: { maintenance: false, appointments: [{ ...ROW, status: 'pending', clientPhone: role === 'banco' ? '393331112233' : ROW.clientPhone }] } } : undefined);
  await withPhone('', answers('operatore'))(async page => { await page.press(page.all('.slip')[0]); assert.equal(page.byText('Va bene'), undefined); assert.match(page.$('sheet').textContent, /risponde chi vede tutta l’agenda/); });
  await withPhone('', answers('banco'))(async page => {
    await page.press(page.all('.slip')[0]); assert.equal(page.$('sheet').querySelector('a').href, 'tel:+393331112233');
    await page.press('Va bene');
    assert.deepEqual(page.sent('status')[0].body, { id: 10, updatedAt: 'v1', status: 'confirmed' }); assert.deepEqual(page.sent('tell')[0].body, { id: 10, kind: 'accepted' });
  });
});

test('novità: si leggono come testo, le nuove sono segnate e poi risultano lette', () => withPhone()(async page => {
  assert.equal(page.$('navNews').textContent, '2');
  await page.go('novita');
  const [gone, created] = page.all('.phone-news .row');
  assert.match(gone.textContent, /Non è più nella tua agenda.*Zoe Mancini, mar 15 dic alle 14:00da Luca/); assert.ok(gone.classList.contains('is-fresh'));
  assert.match(created.textContent, /Nuovo appuntamento.*Ada <i>Po<\/i>.*da WhatsApp/); assert.equal(created.classList.contains('is-fresh'), false);
  assert.deepEqual(page.sent('seen')[0].body, { id: 5 }); assert.equal(page.$('navNews').hidden, true);
}));

test('avvisi: prima il codice, poi risultano accesi', () => {
  let on = false;
  return withPhone('#io', ({ route }) => { if (route === 'alerts-code') on = true; return route === 'me' ? { status: 200, body: { ...ME, alerts: on ? '••• 5566' : null } } : undefined; })(async page => {
    await page.press('Accendi gli avvisi');
    page.$('myPhone').value = '333 444 5566'; await page.submit(page.$('sheet').querySelector('form'));
    assert.deepEqual(page.sent('alerts')[0].body, { phone: '333 444 5566' });
    page.$('myCode').value = '123456'; await page.submit(page.$('sheet').querySelector('form'));
    assert.deepEqual(page.sent('alerts-code')[0].body, { code: '123456' });
    assert.match(page.$('page').textContent, /Ti scrivo al numero ••• 5566/);
  });
});

test('fuori dal Wi‑Fi si dice che i dati possono essere vecchi; scollegato dal computer si torna all’ingresso', async () => {
  let broken = false;
  await withPhone('', () => { if (broken) throw new TypeError('fetch failed'); return undefined; })(async page => {
    broken = true; await page.go('novita');
    assert.equal(page.$('offline').hidden, false); assert.match(page.$('offline').textContent, /Wi‑Fi dell’attività/);
  });
  let removed = false;
  await withPhone('', () => (removed ? { status: 401, body: { error: 'phone_not_connected' } } : undefined))(async page => {
    removed = true; await page.go('novita');
    assert.match(page.$('page').textContent, /Collega il telefono/); assert.equal(page.$('island').hidden, true); assert.equal(page.all('.slip').length, 0);
  });
});
