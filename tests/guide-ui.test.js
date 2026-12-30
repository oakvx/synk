/** La guida di installazione in un browser simulato: chiave, passi, controlli, lavori, comandi. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const VIEW = read('strumenti/guida/index.html');
const PLACES = { '/dashboard/assets/base.js': 'dashboard/assets/base.js', '/dashboard/assets/island.js': 'dashboard/assets/island.js', '/guida.js': 'strumenti/guida/guida.js' };
const SCRIPTS = [...VIEW.matchAll(/<script defer src="([^"]+)"/g)].map(match => match[1]);
const settle = async () => { for (let i = 0; i < 14; i++) await new Promise(resolve => setImmediate(resolve)); };
const KEY = 'a1'.repeat(32);
const NEW = { versione: '1.4.0', pronta: false, importata: false, sospesa: false, acceso: false, file: { licenza: false, chiave: false, google: false }, google: '', calendario: '', codice: '', password: false, telefoni: { aperti: false, indirizzo: '', pubblica: false }, automatico: false, icona: false, bozza: '', lavoro: null };
const READY = { ...NEW, pronta: true, importata: true, acceso: true, password: true };
const FORM = { modo: 'squadra', attivita: 'Officina Prova', persone: [{ id: 'a', nome: 'Marta <b>Verdi</b>', email: 'marta@officina.it' }, { id: 'b', nome: 'Luca Neri', email: 'luca@officina.it' }], servizi: [{ nome: 'Tagliando', minuti: '45', prezzo: '25,50', chi: null }, { nome: 'Gomme', minuti: '30', prezzo: '', chi: ['b'] }],
  orari: [{ giorno: 1, aperto: true, apre: '09:00', chiude: '18:00', pausaDa: '', pausaA: '' }, { giorno: 2, aperto: false, apre: '09:00', chiude: '18:00', pausaDa: '', pausaA: '' }], calendario: 'officina@group.calendar.google.com', codice: 'HW-1', automatico: true, icona: false, passo: 7 };
const FILLED = { ...NEW, file: { licenza: true, chiave: true, google: true }, google: 'synk@prova-1.iam.gserviceaccount.com', password: true, bozza: JSON.stringify(FORM) };

async function open(state = NEW, answers = () => undefined, hash = `#k=${KEY}`) {
  const dom = new JSDOM(VIEW.replaceAll('{{VERSION}}', '9.9.9'), { url: `http://127.0.0.1:50123/${hash}`, runScripts: 'outside-only', pretendToBeVisual: true });
  await new Promise(resolve => dom.window.document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  const { window } = dom, { document } = window, requests = [], context = dom.getInternalVMContext();
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
  window.HTMLDialogElement.prototype.close = function close() { this.removeAttribute('open'); };
  window.scrollTo = () => {};
  const normal = { stato: state, docker: { docker: 'ready' }, lavoro: { lavoro: null } };
  window.fetch = async (url, init = {}) => {
    const request = { route: new URL(url, window.location.href).pathname.replace('/api/', ''), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers };
    requests.push(request);
    const answer = answers(request, requests) || { status: 200, body: structuredClone(request.method === 'POST' && request.route === 'lavoro' ? { ok: true } : normal[request.route] || { ok: true }) };
    return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
  };
  // Nessuna attesa vera: i giri di controllo ogni secondo e mezzo qui sono immediati, i cinque secondi degli avvisi no.
  const real = window.setTimeout.bind(window);
  window.setTimeout = (work, delay = 0) => real(work, delay >= 5000 ? delay : 0);
  for (const name of SCRIPTS) vm.runInContext(read(PLACES[name]), context, { filename: name });
  document.dispatchEvent(new window.Event('DOMContentLoaded'));
  await settle();
  const $ = id => document.getElementById(id), all = selector => [...document.querySelectorAll(selector)];
  const byText = (text, scope = document) => [...scope.querySelectorAll('button')].find(node => node.textContent.trim().startsWith(text));
  const byLabel = (text, index = 0) => all('.field').filter(node => node.textContent.trim().startsWith(text))[index]?.querySelector('input');
  return { window, document, requests, $, all, byText, title: () => document.querySelector('#page h1')?.textContent, sent: route => requests.filter(request => request.route === route && request.method === 'POST'),
    write(label, value, index = 0) { const node = byLabel(label, index); assert.ok(node, `manca ${label}`); node.value = value; node.dispatchEvent(new window.Event('input', { bubbles: true })); },
    async press(target) { const node = typeof target === 'string' ? byText(target) : target; assert.ok(node, `manca ${target}`); assert.equal(node.disabled, false, `spento: ${node.textContent}`); node.click(); await settle(); },
    async until(check) { for (let i = 0; i < 60 && !check(); i++) { await new Promise(resolve => setTimeout(resolve, 5)); await settle(); } assert.ok(check(), document.querySelector('main').textContent); }, close: () => window.close() };
}
const withGuide = (...args) => async work => { const page = await open(...args); try { await work(page); } finally { page.close(); } };

test('la pagina carica solo file che la guida può servire', () => {
  const allowed = read('strumenti/guida-api.ps1');
  for (const [, address] of VIEW.matchAll(/(?:src|href)="(\/[^"]+)"/g)) assert.ok(allowed.includes(`'${address}' = @('`), address);
  assert.doesNotMatch(VIEW, /<script(?! defer src="\/)|\son[a-z]+=|https?:/);
});

test('ogni no del computer ha le sue parole sulla pagina', () => withGuide()(async page => {
  const codes = new Set([...read('strumenti/guida-api.ps1').matchAll(/Deny-SynkGuide \d+ '([a-z_]+)'/g)].map(match => match[1]));
  for (const internal of ['richiesta', 'troppo_lungo', 'lavoro_sconosciuto']) codes.delete(internal);
  for (const kind of ['google', 'chiave', 'licenza']) codes.add(`file_${kind}`);
  assert.ok(codes.size > 25);
  const known = page.window.eval('Object.keys(ERRORS)');
  for (const code of codes) assert.ok(known.includes(code), code);
}));

test('la chiave sparisce dall’indirizzo e accompagna ogni richiesta', () => withGuide()(async page => {
  assert.equal(page.window.location.href, 'http://127.0.0.1:50123/');
  assert.ok(page.requests.length >= 2 && page.requests.every(request => request.headers['X-Synk-Key'] === KEY));
  assert.match(page.title(), /Prima il motore/);
}));

test('guida già chiusa: la pagina dice come riaprirla', () => withGuide(NEW, () => ({ status: 403, body: { error: 'non_da_qui' } }), '')(async page => {
  assert.match(page.title(), /La guida è chiusa/);
  assert.match(page.$('page').textContent, /doppio clic su INSTALLA_SYNK/);
}));

test('Docker spento: si accende da qui e «Avanti» si sblocca da solo', async () => {
  let state = 'starting';
  await withGuide(NEW, ({ route, body }) => { if (route !== 'docker') return undefined; if (body.apri) setTimeout(() => { state = 'ready'; }, 20); return { status: 200, body: { docker: state } }; })(async page => {
    assert.equal(page.$('next').disabled, true);
    await page.press('Accendi Docker');
    await page.until(() => !page.$('next').disabled);
    assert.match(page.$('page').textContent, /Docker è acceso/);
  });
  await withGuide(NEW, ({ route }) => (route === 'docker' ? { status: 200, body: { docker: 'missing_cli' } } : undefined))(async page => {
    const link = page.all('#page a').find(node => /Scarica Docker/.test(node.textContent));
    assert.equal(new URL(link.href).hostname, 'www.docker.com'); assert.equal(link.rel, 'noopener noreferrer');
  });
});

test('i passi in fila: ognuno controlla, salva gli appunti senza password e aggiunge un foglietto', () => withGuide()(async page => {
  await page.press('Avanti');
  await page.press('Avanti'); assert.match(page.$('toast').textContent, /Scrivi il nome dell’attività/);
  page.write('Come si chiama?', 'Officina Prova');
  await page.press('Avanti'); assert.match(page.$('toast').textContent, /da solo o in squadra/);
  const solo = page.all('input[name="modo"]')[0]; solo.checked = true; solo.dispatchEvent(new page.window.Event('change'));
  page.write('Il tuo nome', 'Marta'); page.write('Il tuo indirizzo Google', 'marta');
  await page.press('Avanti'); assert.match(page.$('toast').textContent, /indirizzi Google/);
  page.write('Il tuo indirizzo Google', 'marta@officina.it');
  await page.press('Avanti');
  assert.match(page.title(), /Cosa si prenota/);
  assert.equal(page.all('#page fieldset').length, 0, 'da soli non si chiede chi fa cosa');
  const notes = JSON.parse(page.sent('bozza').at(-1).body.bozza);
  assert.equal(notes.attivita, 'Officina Prova'); assert.equal(notes.passo, 2); assert.equal('password' in notes, false);
  assert.equal(page.all('#steps .is-done').length, 2);
  assert.equal(page.byText('Orari', page.$('steps')).disabled, true, 'non si salta avanti');
  page.write('Servizio', 'Tagliando'); page.write('Prezzo', '1.234,5');
  await page.press('Avanti'); assert.match(page.$('toast').textContent, /prezzo in euro/);
}));

test('chi fa cosa: togliere una persona la toglie anche dai servizi', () => withGuide({ ...FILLED, bozza: JSON.stringify({ ...FORM, passo: 2 }) })(async page => {
  assert.match(page.title(), /Cosa si prenota/);
  assert.equal(page.document.querySelector('#page b'), null, 'il nome resta testo');
  assert.deepEqual(page.all('#page input[type="checkbox"]').map(node => node.checked), [true, true, false, true]);
  await page.press('La tua attività'); await page.press(page.all('#page .entry button')[1]);
  await page.press('Avanti'); await page.press('Avanti');
  assert.match(page.$('toast').textContent, /Scegli chi fa ogni servizio/);
}));

test('Google e licenza: i file si riconoscono da soli e l’indirizzo da condividere si copia', () => withGuide({ ...FILLED, file: { licenza: false, chiave: false, google: false }, google: '' }, ({ route, body }) => {
  if (route !== 'file') return undefined;
  const kind = body.testo.startsWith('{') ? 'google' : body.testo.startsWith('LIC') ? 'licenza' : 'chiave';
  return { status: 200, body: { file: kind, google: FILLED.google } };
})(async page => {
  assert.match(page.title(), /Google Calendar/, 'si riprende dal primo passo incompleto');
  await page.press('Avanti'); assert.match(page.$('toast').textContent, /Manca ancora il file di Google/);
  const give = async (...texts) => { const input = page.document.querySelector('.drop input'); Object.defineProperty(input, 'files', { value: texts.map(text => ({ size: text.length, text: async () => text })) }); input.dispatchEvent(new page.window.Event('change')); await settle(); };
  await give('{"type":"service_account"}');
  assert.match(page.$('page').textContent, /synk@prova-1\.iam\.gserviceaccount\.com/);
  await page.press('Avanti'); assert.match(page.title(), /La tua licenza/);
  await give('LIC=1', '-----BEGIN PUBLIC KEY-----');
  assert.equal(page.all('#page .row .is-good').length, 2);
  assert.match(page.$('toast').textContent, /la licenza e la chiave pubblica/);
}));

test('accendi: manda i dati, sceglie le comodità, segue il lavoro e racconta i passi', async () => {
  const jobs = [{ nome: 'prepara', stato: 'corre', passo: 'docker' }, { nome: 'prepara', stato: 'corre', passo: 'preparo' }];
  const stuck = { nome: 'prepara', stato: 'fermo', passo: 'controllo', problema: 'Controlli', controlli: [{ id: 'license', label: 'Licenza <i>firmata</i>', status: 'fail', help: 'Non vale per questo computer.' }, { id: 'salon_config', label: 'Dati', status: 'pass', help: '' }] };
  const seen = [];
  await withGuide(FILLED, ({ route, method }) => (route === 'lavoro' && method === 'GET' ? { status: 200, body: { lavoro: jobs.shift() || stuck } } : undefined))(async page => {
    assert.match(page.title(), /Ci siamo/);
    new page.window.MutationObserver(() => { const now = page.document.querySelector('.jobs .is-now strong')?.textContent; if (now) seen.push(now); }).observe(page.$('page'), { childList: true, subtree: true });
    await page.press('Prepara e accendi synk');
    const body = page.sent('configura')[0].body;
    assert.deepEqual(body.servizi.map(service => service.chi), [[0, 1], [1]]);
    assert.deepEqual(body.orari, [{ giorno: 1, apre: '09:00', chiude: '18:00', pausaDa: '', pausaA: '' }]);
    assert.equal('password' in body, false, 'quella già scelta resta');
    assert.deepEqual(page.sent('comodita')[0].body, { automatico: true, icona: false });
    assert.deepEqual(page.sent('lavoro')[0].body, { nome: 'prepara' });
    await page.until(() => page.title() === 'Si è fermato');
    assert.ok(seen.includes('Accendo Docker') && seen.includes('Monto synk su questo computer'));
    assert.equal(page.all('#page .row').length, 1, 'solo quello che non va'); assert.equal(page.document.querySelector('#page i'), null);
    await page.press('Sistema'); assert.match(page.title(), /La tua licenza/);
  });
});

test('un no del computer riporta al passo giusto', () => withGuide(FILLED, ({ route }) => (route === 'configura' ? { status: 422, body: { error: 'calendario', dove: 'google' } } : undefined))(async page => {
  await page.press('Prepara e accendi synk');
  assert.match(page.title(), /Google Calendar/); assert.match(page.$('toast').textContent, /ID del calendario/);
  assert.equal(page.sent('lavoro').length, 0);
}));

test('riaperta a metà lavoro: riprende a seguirlo, non lo rifà', () => withGuide({ ...FILLED, lavoro: { nome: 'prepara', stato: 'corre', passo: 'scarico' } }, ({ route }) => (route === 'lavoro' ? { status: 200, body: { lavoro: { nome: 'prepara', stato: 'corre', passo: 'scarico' } } } : undefined))(async page => {
  assert.equal(page.title(), 'Sto preparando synk'); assert.equal(page.sent('lavoro').length, 0);
  assert.equal(page.all('.jobs .is-done').length, 1); assert.match(page.document.querySelector('.jobs .is-now').textContent, /Scarico quello che manca/);
}));

test('installato: icona sul desktop accende da sola, altrimenti restano i comandi', async () => {
  const off = { ...READY, acceso: false };
  await withGuide(off, ({ route, method }) => (route === 'lavoro' && method === 'GET' ? { status: 200, body: { lavoro: { nome: 'avvia', stato: 'corre', passo: 'accendo' } } } : undefined), `#k=${KEY}&accendi=1`)(async page => {
    assert.deepEqual(page.sent('lavoro').map(request => request.body), [{ nome: 'avvia' }]); assert.equal(page.title(), 'Sto accendendo synk');
  });
  await withGuide(off)(async page => { assert.equal(page.sent('lavoro').length, 0); assert.equal(page.title(), 'synk è spento'); assert.ok(page.byText('Accendi synk')); });
  await withGuide({ ...off, sospesa: true }, undefined, `#k=${KEY}&accendi=1`)(async page => { assert.equal(page.sent('lavoro').length, 0); assert.match(page.document.querySelector('.trouble').textContent, /sospesa/); });
});

test('telefoni: aprire chiede il permesso a Windows, un no si spiega e non cambia niente', () => withGuide(READY, ({ route, method }) => (route === 'lavoro' && method === 'GET' ? { status: 200, body: { lavoro: { nome: 'telefoni-apri', stato: 'fermo', passo: 'permesso', problema: 'Permesso di Windows non concesso: ingresso dei telefoni rimasto chiuso.' } } } : undefined))(async page => {
  await page.press('Apri ai telefoni');
  assert.deepEqual(page.sent('lavoro')[0].body, { nome: 'telefoni-apri' });
  await page.until(() => /rispondi Sì alla sua finestra/.test(page.$('toast').textContent));
  assert.ok(page.byText('Apri ai telefoni'));
}));

test('telefoni aperti: rete a posto, pubblica o assente si distinguono', async () => {
  const phones = telefoni => ({ ...READY, telefoni });
  await withGuide(phones({ aperti: true, indirizzo: '192.168.1.20:8787', pubblica: false }))(async page => { assert.match(page.$('page').textContent, /Aperto su 192\.168\.1\.20:8787/); assert.ok(page.byText('Ricontrolla la rete') && page.byText('Chiudi ai telefoni')); });
  await withGuide(phones({ aperti: true, indirizzo: '192.168.1.20:8787', pubblica: true }))(async page => { assert.match(page.$('page').textContent, /considera pubblica questa rete/); assert.match(page.document.querySelector('.is-bad').textContent, /Fermati da Windows/); });
  await withGuide(phones({ aperti: true, indirizzo: '', pubblica: false }))(async page => assert.match(page.$('page').textContent, /non è collegato alla rete/));
});

test('la password si vede solo chiedendola; spegnere chiede conferma', () => withGuide(READY, ({ route, method }) => (route === 'password' ? { status: 200, body: { password: 'cavalloverdeblu' } } : route === 'lavoro' && method === 'GET' ? { status: 200, body: { lavoro: { nome: 'spegni', stato: 'fatto' } } } : undefined))(async page => {
  assert.doesNotMatch(page.$('page').textContent, /cavallo/);
  await page.press('Fammela vedere'); assert.match(page.$('page').textContent, /cavalloverdeblu/);
  await page.press('Nascondi'); assert.doesNotMatch(page.$('page').textContent, /cavallo/);
  await page.press('Spegni'); assert.equal(page.sent('lavoro').length, 0); assert.match(page.$('sheet').textContent, /nessuno risponde su WhatsApp/);
  await page.press(page.byText('Spegni', page.$('sheet'))); assert.deepEqual(page.sent('lavoro')[0].body, { nome: 'spegni' });
}));
