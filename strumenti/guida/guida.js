'use strict';
/* la guida: installa synk la prima volta, poi lo accende, lo spegne e apre l'ingresso dei telefoni.
   parla solo con strumenti/guida.ps1 su questo computer. la password scelta non finisce negli appunti */

const GUIDE = { key: '', state: null, form: null, password: '', docker: '', step: 0, view: 0 };
const DASHBOARD = 'http://127.0.0.1:8080/';
const WEEK = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
Object.assign(ERRORS, {
  connection_lost: 'La guida si è chiusa. Riaprila con un doppio clic su INSTALLA_SYNK: i dati scritti sono rimasti.',
  non_da_qui: 'Questa pagina è di una guida già chiusa. Riaprila con un doppio clic su INSTALLA_SYNK.',
  manca_nome: 'Scrivi il nome dell’attività.', manca_squadra: 'Aggiungi almeno una persona.', persona_nome: 'Scrivi il nome di ogni persona.',
  persona_email: 'Controlla gli indirizzi Google: ne serve uno vero per ogni persona.', persona_doppia: 'Due persone hanno lo stesso indirizzo Google: ognuno ha il suo.',
  manca_servizio: 'Aggiungi almeno un servizio.', servizio_nome: 'Scrivi il nome di ogni servizio.', servizio_doppio: 'Due servizi hanno lo stesso nome.',
  servizio_minuti: 'La durata va da 1 a 960 minuti, senza virgole.', servizio_prezzo: 'Scrivi il prezzo in euro, per esempio 25 oppure 25,50.', servizio_chi: 'Scegli chi fa ogni servizio.',
  manca_orario: 'Segna almeno un giorno di apertura.', orario: 'La chiusura deve venire dopo l’apertura.', pausa: 'La pausa deve stare dentro l’orario di apertura.',
  calendario: 'Controlla l’ID del calendario: assomiglia a un indirizzo email.', codice: 'Controlla il codice di installazione: lettere, numeri e trattini, senza spazi.',
  password: 'Scegline una da 12 a 128 caratteri, senza spazi, accenti, virgolette, \\, $ e #.',
  file_sconosciuto: 'Non è uno dei file che servono. Usa quelli originali, senza aprirli e salvarli di nuovo.', file_licenza: 'Il file della licenza è incompleto: fatti rimandare l’originale.',
  file_chiave: 'La chiave pubblica è incompleta: fatti rimandare l’originale.', file_google: 'Serve il file JSON di un account di servizio Google, quello con la chiave dentro.', file_privata: 'Questa è una chiave privata: non serve qui e non va data a nessuno.',
  gia_installata: 'synk è già installato: queste cose adesso si cambiano dalla dashboard.', lavoro_in_corso: 'Sto già lavorando: aspetta che finisca.', manca_qualcosa: 'Manca ancora qualcosa: torna ai passi senza spunta.',
  docker_spento: 'Docker si è spento. Accendilo dal primo passo e riprova.', docker_assente: 'Non trovo Docker Desktop su questo computer.',
  automatico: 'Windows non mi lascia impostare l’accensione automatica: c’è già un altro collegamento di synk.', icona: 'Sul desktop c’è già un altro collegamento che si chiama synk.',
});
const api = (path, body) => request(`/api/${path}`, { method: body === undefined ? 'GET' : 'POST', body, headers: { 'X-Synk-Key': GUIDE.key }, timeout: 60000 });
const page = (...content) => { GUIDE.view++; fill($('page'), ...content); };
const where = text => { $('where').textContent = text; document.title = `${text} · synk`; islandFit(); };
const paper = (...content) => el('div', { class: 'paper' }, ...content);
const link = (text, href, props = {}) => el('a', { class: 'as-button', text, href, target: '_blank', rel: 'noopener noreferrer', ...props });
const copyable = text => [el('strong', { class: 'copy', text }), ' ', navigator.clipboard && button('Copia', async () => { await navigator.clipboard.writeText(text); toast('Copiato.'); }, { class: 'quiet' })];
const focusLast = list => [...list.querySelectorAll('.entry')].at(-1).querySelector('input').focus();
/** un campo legato a una voce degli appunti */
function input(target, key, props = {}) {
  const node = el('input', { type: 'text', value: target[key] ?? '', autocomplete: 'off', ...props });
  node.addEventListener('input', () => { target[key] = node.value; });
  return node;
}

// ---- appunti: restano sul computer finche' synk non e' installato ----
let lastId = 0;
const newId = () => { lastId += 1; return `n${Date.now().toString(36)}${lastId}`; };
const newPerson = () => ({ id: newId(), nome: '', email: '' });
const newService = () => ({ nome: '', minuti: '30', prezzo: '', chi: null });
function newForm() {
  return { modo: '', attivita: '', persone: [newPerson()], servizi: [newService()], calendario: '', codice: '', automatico: true, icona: true, passo: 0,
    orari: WEEK.map((_, i) => ({ giorno: i + 1, aperto: i < 6, apre: '09:00', chiude: i === 5 ? '13:00' : '18:00', pausaDa: '', pausaA: '' })) };
}
function readForm(state) {
  let saved = {};
  try { saved = JSON.parse(state.bozza || '{}') || {}; } catch { /* appunti rovinati: si riparte dai campi vuoti */ }
  const form = { ...newForm(), ...saved };
  form.calendario ||= state.calendario || ''; form.codice ||= state.codice || '';
  return form;
}
const saveForm = () => api('bozza', { bozza: JSON.stringify(GUIDE.form) });
const people = () => GUIDE.form.persone;

// ---- controlli: gli stessi del computer, detti prima ----
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const same = list => new Set(list.map(value => value.trim().toLocaleLowerCase('it'))).size !== list.length;
const CHECKS = {
  docker: () => (GUIDE.docker === 'ready' ? '' : 'docker_spento'),
  attivita() {
    const form = GUIDE.form;
    if (!form.attivita.trim()) return 'manca_nome';
    if (!form.modo) return 'manca_modo';
    if (form.persone.some(person => !person.nome.trim())) return 'persona_nome';
    if (form.persone.some(person => !EMAIL.test(person.email.trim()))) return 'persona_email';
    return same(form.persone.map(person => person.email)) ? 'persona_doppia' : '';
  },
  servizi() {
    const list = GUIDE.form.servizi;
    if (!list.length) return 'manca_servizio';
    if (list.some(service => !service.nome.trim())) return 'servizio_nome';
    if (same(list.map(service => service.nome))) return 'servizio_doppio';
    if (list.some(service => !/^\d{1,3}$/.test(String(service.minuti).trim()) || Number(service.minuti) < 1 || Number(service.minuti) > 960)) return 'servizio_minuti';
    if (list.some(service => !/^(?:\d{1,7}(?:[.,]\d{1,2})?)?$/.test(String(service.prezzo).trim()))) return 'servizio_prezzo';
    return list.some(service => !whoDoes(service).length) ? 'servizio_chi' : '';
  },
  orari() {
    const open = GUIDE.form.orari.filter(day => day.aperto);
    if (!open.length) return 'manca_orario';
    if (open.some(day => !CLOCK.test(day.apre) || !CLOCK.test(day.chiude) || day.chiude <= day.apre)) return 'orario';
    return open.some(day => (day.pausaDa || day.pausaA) && !(CLOCK.test(day.pausaDa) && CLOCK.test(day.pausaA) && day.pausaDa < day.pausaA && day.pausaDa >= day.apre && day.pausaA <= day.chiude)) ? 'pausa' : '';
  },
  google: () => (!GUIDE.state.file.google ? 'manca_google' : EMAIL.test(GUIDE.form.calendario.trim()) ? '' : 'calendario'),
  licenza: () => (!GUIDE.state.file.licenza || !GUIDE.state.file.chiave ? 'manca_licenza' : /^[A-Za-z0-9_-]{3,160}$/.test(GUIDE.form.codice.trim()) ? '' : 'codice'),
  password: () => ((GUIDE.state.password && !GUIDE.password) || (/^[\x21-\x7e]{12,128}$/.test(GUIDE.password) && !/[$#"'\\]/.test(GUIDE.password)) ? '' : 'password'),
  accendi: () => '',
};
Object.assign(ERRORS, { manca_modo: 'Dimmi se lavori da solo o in squadra.', manca_google: 'Manca ancora il file di Google.', manca_licenza: 'Mancano ancora i file della licenza: sono due.' });
/** chi non e' piu' in squadra esce da solo anche dai servizi. senza scelta vuol dire tutti */
const whoDoes = service => (service.chi === null ? people() : people().filter(person => service.chi.includes(person.id)));

// ---- i passi ----
const STEPS = [
  { id: 'docker', name: 'Docker', draw: drawDocker }, { id: 'attivita', name: 'La tua attività', draw: drawPlace }, { id: 'servizi', name: 'Servizi', draw: drawServices },
  { id: 'orari', name: 'Orari', draw: drawHours }, { id: 'google', name: 'Google Calendar', draw: drawGoogle }, { id: 'licenza', name: 'Licenza', draw: drawLicence },
  { id: 'password', name: 'Password', draw: drawPassword }, { id: 'accendi', name: 'Accendi synk', draw: drawReady },
];
const firstOpen = () => STEPS.findIndex(step => CHECKS[step.id]() !== '');
function drawSide(dropping = false) {
  const reach = firstOpen() < 0 ? STEPS.length - 1 : firstOpen();
  const done = STEPS.map((step, i) => i < STEPS.length - 1 && i <= GUIDE.form.passo && CHECKS[step.id]() === '');
  fill($('steps'), STEPS.map((step, i) => el('li', {}, button(step.name, () => goStep(i), { class: done[i] ? 'is-done' : '', disabled: i > reach && i !== GUIDE.step, 'aria-current': i === GUIDE.step ? 'step' : null }))));
  drawSpike(done.filter(Boolean).length, { dropping });
}
function goStep(index, { dropping = false } = {}) {
  GUIDE.step = Math.max(0, Math.min(index, STEPS.length - 1));
  hush();
  GUIDE.form.passo = Math.max(GUIDE.form.passo, GUIDE.step);
  $('side').hidden = false;
  where(`Passo ${GUIDE.step + 1} di ${STEPS.length}`);
  drawSide(dropping);
  STEPS[GUIDE.step].draw();
  scrollTo({ top: 0 });
  $('page').querySelector('input:not([type="file"], [type="checkbox"], [type="radio"])')?.focus({ preventScroll: true });
}
const redraw = () => goStep(GUIDE.step);
/** un avviso vecchio non copre quello nuovo e non segue la persona nel passo dopo */
function hush() { Island.queue = []; islandSkip(); }
async function nextStep() {
  hush();
  const problem = CHECKS[STEPS[GUIDE.step].id]();
  if (problem) throw Object.assign(new Error(problem), { code: problem });
  GUIDE.form.passo = Math.max(GUIDE.form.passo, GUIDE.step + 1);
  await saveForm();
  goStep(GUIDE.step + 1, { dropping: true });
}
const steps = (label = 'Avanti', work = nextStep) => el('div', { class: 'next' }, button(label, work, { class: 'primary', id: 'next' }), GUIDE.step > 0 && button('Indietro', () => goStep(GUIDE.step - 1), { class: 'quiet' }));

const DOCKER = {
  ready: ['Docker è acceso', 'Si può andare avanti.'],
  starting: ['Docker è spento, o si sta accendendo', 'La prima volta ci mette qualche minuto. Se apre una finestra accetta le condizioni; l’account non serve.'],
  missing_cli: ['Manca Docker Desktop', 'Scaricalo e installalo lasciando le scelte come sono. Se chiede di riavviare il computer, riavvia e poi riapri INSTALLA_SYNK: riprendi da qui.'],
  missing_compose: ['Docker Desktop è troppo vecchio', 'Aggiornalo dal suo menu, poi torna qui.'],
  windows_engine: ['Docker è in modalità Windows', 'Clic destro sulla balena vicino all’orologio, poi «Switch to Linux containers».'],
  remote_context: ['Docker sta usando un altro computer', 'Scegli il contesto «desktop-linux» nelle impostazioni di Docker Desktop.'],
};
DOCKER.context_unavailable = DOCKER.starting;
function drawDocker() {
  const box = paper(), actions = steps();
  page(el('h1', { text: 'Prima il motore' }), el('p', { class: 'lead', text: 'synk vive su questo computer, dentro un programma che si chiama Docker Desktop. È gratis per le aziende sotto i 250 dipendenti e i 10 milioni di dollari di fatturato.' }), box, actions);
  const view = GUIDE.view;
  let opening = false;
  const show = () => {
    const [title, text] = DOCKER[GUIDE.docker] || ['Guardo se c’è Docker…', 'Un attimo.'];
    fill(box, el('div', { class: 'paper-head' }, el('h2', { text: title }), GUIDE.docker === 'ready' && el('b', { class: 'tag is-good', text: 'A posto' })), el('p', { text: opening && GUIDE.docker !== 'ready' ? DOCKER.starting[1] : text }),
      el('div', { class: 'actions' }, GUIDE.docker === 'missing_cli' && link('Scarica Docker Desktop', 'https://www.docker.com/products/docker-desktop/'),
        ['starting', 'context_unavailable'].includes(GUIDE.docker) && !opening && button('Accendi Docker', async () => { await api('docker', { apri: true }); opening = true; show(); }, { class: 'primary' }),
        opening && GUIDE.docker !== 'ready' && el('b', { class: 'tag is-ask', text: 'Si sta accendendo' })));
    $('next').disabled = GUIDE.docker !== 'ready';
  };
  const look = async () => {
    if (GUIDE.view !== view) return;
    try { GUIDE.docker = (await api('docker', {})).docker; if (GUIDE.view === view) { show(); drawSide(); } }
    catch (error) { if (GUIDE.view === view) fill(box, el('p', { class: 'trouble', text: errorText(error) })); }
    if (GUIDE.docker !== 'ready') setTimeout(look, 4000);
  };
  show();
  void look();
}

function drawPlace() {
  const form = GUIDE.form, list = el('div', { class: 'entries' });
  const show = () => fill(list, people().map((person, i) => el('div', { class: 'entry' }, field(form.modo === 'solo' ? 'Il tuo nome' : 'Nome', input(person, 'nome', { maxLength: 120 })),
    field(form.modo === 'solo' ? 'Il tuo indirizzo Google' : 'Il suo indirizzo Google', input(person, 'email', { type: 'email', maxLength: 254, placeholder: 'nome@gmail.com' })),
    people().length > 1 && button('Togli', () => { form.persone.splice(i, 1); show(); }, { class: 'quiet', 'aria-label': `Togli ${person.nome || 'questa persona'}` }))),
  form.modo === 'squadra' && el('div', { class: 'actions' }, button('Aggiungi una persona', () => { form.persone.push(newPerson()); show(); focusLast(list); })));
  const mode = (value, text) => el('label', { class: 'choice' }, el('input', { type: 'radio', name: 'modo', checked: form.modo === value, on: { change() {
    form.modo = value;
    if (value === 'solo') form.persone.length = 1; else if (form.persone.length < 2) form.persone.push(newPerson());
    show();
  } } }), el('span', { text }));
  show();
  page(el('h1', { text: 'La tua attività' }), el('p', { class: 'lead', text: 'Il nome che leggono i clienti nei messaggi, e chi prende gli appuntamenti.' }),
    paper(field('Come si chiama?', input(form, 'attivita', { maxLength: 80, placeholder: 'Officina Rossi' })),
      el('fieldset', {}, el('legend', { text: 'Lavorate in più di uno?' }), el('div', { class: 'choices' }, mode('solo', 'Lavoro da solo'), mode('squadra', 'Siamo in più')))),
    paper(el('h2', { text: 'Chi prende gli appuntamenti' }), el('p', { text: 'Ognuno ha il suo Google Calendar: synk ci scrive gli appuntamenti e legge gli impegni.' }), list), steps());
}

function drawServices() {
  const form = GUIDE.form, list = el('div', { class: 'entries' });
  const show = () => fill(list, form.servizi.map((service, i) => el('div', { class: 'entry is-service' }, field('Servizio', input(service, 'nome', { maxLength: 120, placeholder: i ? '' : 'Tagliando' })),
    field('Minuti', input(service, 'minuti', { type: 'number', min: 1, max: 960 })), field('Prezzo €', input(service, 'prezzo', { inputMode: 'decimal', placeholder: '0' })),
    form.servizi.length > 1 && button('Togli', () => { form.servizi.splice(i, 1); show(); }, { class: 'quiet', 'aria-label': `Togli ${service.nome || 'questo servizio'}` }),
    people().length > 1 && el('fieldset', {}, el('legend', { text: 'Chi lo fa' }), el('div', { class: 'choices' }, people().map(person => el('label', { class: 'choice' }, el('input', { type: 'checkbox', checked: whoDoes(service).includes(person), on: { change(event) {
      const now = new Set(whoDoes(service).map(item => item.id));
      now[event.target.checked ? 'add' : 'delete'](person.id);
      service.chi = now.size === people().length ? null : [...now];
    } } }), el('span', { text: person.nome.trim() || 'Senza nome' }))))))),
  el('div', { class: 'actions' }, button('Aggiungi un servizio', () => { form.servizi.push(newService()); show(); focusLast(list); })));
  show();
  page(el('h1', { text: 'Cosa si prenota' }), el('p', { class: 'lead', text: 'Bastano i due o tre servizi più richiesti: gli altri li aggiungi dalla dashboard quando vuoi.' }), paper(list), steps());
}

function drawHours() {
  const form = GUIDE.form, list = el('div', { class: 'week-hours' });
  const clockInput = (day, key, label) => input(day, key, { type: 'time', 'aria-label': `${label} ${WEEK[day.giorno - 1]}` });
  const show = () => fill(list, form.orari.map(day => el('div', {}, el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: day.aperto, on: { change(event) { day.aperto = event.target.checked; show(); } } }), WEEK[day.giorno - 1]),
    ...(!day.aperto ? [el('span', { class: 'note', text: 'chiuso' })] : [clockInput(day, 'apre', 'Apertura'), clockInput(day, 'chiude', 'Chiusura'),
      day.pausaDa || day.pausaA ? el('div', { class: 'break' }, el('span', { class: 'note', text: 'pausa' }), clockInput(day, 'pausaDa', 'Inizio pausa'), clockInput(day, 'pausaA', 'Fine pausa'), button('Togli', () => { day.pausaDa = day.pausaA = ''; show(); }, { class: 'quiet', 'aria-label': `Togli la pausa di ${WEEK[day.giorno - 1]}` })) :
        button('Metti una pausa', () => { day.pausaDa = '13:00'; day.pausaA = '14:00'; show(); }, { class: 'quiet', 'aria-label': `Metti una pausa ${WEEK[day.giorno - 1]}` })]))));
  show();
  page(el('h1', { text: 'Quando siete aperti' }), el('p', { class: 'lead', text: 'synk propone solo orari in cui siete aperti. Ferie e giorni di chiusura si segnano poi dalla dashboard.' }),
    paper(list, el('div', { class: 'actions' }, button('Copia il lunedì sugli altri giorni aperti', () => { const [first, ...others] = form.orari; for (const day of others) if (day.aperto) Object.assign(day, { apre: first.apre, chiude: first.chiude, pausaDa: first.pausaDa, pausaA: first.pausaA }); show(); }, { class: 'quiet' }))), steps());
}

const FILES = { licenza: 'la licenza', chiave: 'la chiave pubblica', google: 'il file di Google' };
/** un posto solo per tutti i file: li riconosce il computer guardandoci dentro */
function dropZone(title, text) {
  const pick = el('input', { type: 'file', multiple: true, 'aria-label': title });
  const zone = el('div', { class: 'drop' }, el('strong', { text: title }), el('span', { class: 'note', text }), pick);
  const take = files => act(null, async () => {
    const taken = [];
    for (const file of files) {
      if (file.size > 65536) throw Object.assign(new Error('file_sconosciuto'), { code: 'file_sconosciuto' });
      const answer = await api('file', { testo: await file.text() });
      GUIDE.state.file[answer.file] = true; GUIDE.state.google = answer.google;
      taken.push(FILES[answer.file]);
    }
    if (taken.length) { redraw(); toast(`Ho preso ${taken.join(' e ')}.`); }
  });
  pick.addEventListener('change', () => void take([...pick.files]));
  for (const name of ['dragenter', 'dragover']) zone.addEventListener(name, event => { event.preventDefault(); zone.classList.add('is-over'); });
  for (const name of ['dragleave', 'drop']) zone.addEventListener(name, () => zone.classList.remove('is-over'));
  zone.addEventListener('drop', event => { event.preventDefault(); void take([...event.dataTransfer.files]); });
  return zone;
}
const have = (label, ok) => el('div', { class: 'row' }, el('strong', { text: label }), el('b', { class: `tag ${ok ? 'is-good' : 'is-ask'}`, text: ok ? 'C’è' : 'Manca' }));
function drawGoogle() {
  const { state, form } = GUIDE, got = state.file.google;
  page(el('h1', { text: 'Google Calendar' }), el('p', { class: 'lead', text: 'synk ha un suo indirizzo Google, come un collaboratore: gli dai un file per entrare e gli condividi i calendari.' }),
    paper(el('div', { class: 'paper-head' }, el('h2', { text: 'Il file per entrare' }), got && el('b', { class: 'tag is-good', text: 'C’è' })),
      !got && el('p', { text: 'Se te l’ha preparato chi ti ha dato synk, trascinalo qui e basta. Altrimenti si crea così, una volta sola:' }),
      !got && el('ol', { class: 'steps' }, el('li', {}, 'Entra in ', el('a', { href: 'https://console.cloud.google.com/', target: '_blank', rel: 'noopener noreferrer', text: 'console.cloud.google.com' }), ' e crea un progetto.'), el('li', { text: 'Cerca «Google Calendar API» e premi Abilita.' }),
        el('li', { text: 'In «IAM e amministrazione», «Account di servizio», creane uno: il nome che vuoi, nessun ruolo.' }), el('li', { text: 'Aprilo, «Chiavi», «Aggiungi chiave», «JSON»: il file si scarica da solo.' })),
      dropZone(got ? 'Trascina qui il file per cambiarlo' : 'Trascina qui il file', 'oppure fai clic per cercarlo. Resta su questo computer.')),
    got && paper(el('h2', { text: 'Condividi i calendari' }), el('p', {}, 'Da calendar.google.com, nelle impostazioni di ogni calendario, «Condividi con persone specifiche»: aggiungi ', copyable(state.google), ' e scegli «Apportare modifiche agli eventi».'),
      el('p', { text: people().length > 1 ? 'Lo fa ognuno per il suo, e tu per quello dell’attività.' : 'Vale per il tuo e per quello dell’attività.' }),
      field('ID del calendario dell’attività', input(form, 'calendario', { maxLength: 254, placeholder: '…@group.calendar.google.com' }), 'Sta in fondo alle impostazioni di quel calendario, alla voce «Integra calendario». Se usi un calendario solo, scrivi il tuo indirizzo Google.')), steps());
}
function drawLicence() {
  const { file } = GUIDE.state;
  page(el('h1', { text: 'La tua licenza' }), el('p', { class: 'lead', text: 'Con l’acquisto ricevi due file e un codice.' }),
    paper(el('div', { class: 'rows' }, have('La licenza', file.licenza), have('La chiave pubblica', file.chiave)), dropZone(file.licenza && file.chiave ? 'Trascina qui un file per cambiarlo' : 'Trascina qui i due file, anche insieme', 'oppure fai clic per cercarli'),
      field('Codice di installazione', input(GUIDE.form, 'codice', { maxLength: 160, spellcheck: false }), 'È scritto insieme alla licenza, a volte come HWID. Vale solo per questo computer.')),
    el('p', {}, 'Non ce l’hai ancora? ', el('a', { href: 'mailto:oakvx7@gmail.com?subject=Licenza%20synk', text: 'Chiedila a chi fa synk' }), ' e riprendi da qui quando arriva: quello che hai scritto resta.'), steps());
}
function drawPassword() {
  const form = GUIDE.form, secret = el('input', { type: 'password', autocomplete: 'new-password', maxLength: 128, value: GUIDE.password, on: { input(event) { GUIDE.password = event.target.value; } } });
  const tick = (key, text) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: form[key], on: { change(event) { form[key] = event.target.checked; } } }), text);
  page(el('h1', { text: 'La password di synk' }), el('p', { class: 'lead', text: 'La chiede la dashboard quando la apri: dentro ci sono i tuoi clienti.' }),
    paper(field(GUIDE.state.password ? 'Password nuova, solo se vuoi cambiarla' : 'Scegli una password', secret, 'Almeno 12 caratteri, senza spazi né accenti. Tre parole attaccate vanno benissimo.'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', on: { change(event) { secret.type = event.target.checked ? 'text' : 'password'; } } }), 'Fammela vedere')),
    paper(el('h2', { text: 'Su questo computer' }), tick('automatico', 'Accendi synk quando accendo il computer'), tick('icona', 'Metti synk sul desktop'), el('p', { class: 'note', text: 'synk lavora in sottofondo: non resta nessuna finestra aperta.' })), steps());
}
function drawReady() {
  const form = GUIDE.form, open = form.orari.filter(day => day.aperto);
  page(el('h1', { text: 'Ci siamo' }), el('p', { class: 'lead', text: 'Un’occhiata e si accende. Poi colleghi WhatsApp con un codice da inquadrare.' }),
    paper(el('dl', { class: 'facts' }, el('dt', { text: 'Attività' }), el('dd', { text: form.attivita }), el('dt', { text: 'Chi ci lavora' }), el('dd', { text: people().map(person => person.nome).join(', ') }),
      el('dt', { text: 'Servizi' }), el('dd', { text: form.servizi.map(service => service.nome).join(', ') }), el('dt', { text: 'Aperti' }), el('dd', { text: open.map(day => WEEK[day.giorno - 1]).join(', ') }))),
    el('p', { text: 'La prima volta scarica i suoi pezzi da Internet e ci vogliono diversi minuti. Intanto puoi usare il computer, e anche chiudere questa pagina.' }), steps('Prepara e accendi synk', install));
}
/** quello che il computer si aspetta: chi fa cosa diventa un numero, la password viaggia solo qui */
function setupBody() {
  const form = GUIDE.form;
  return { modo: form.modo, attivita: form.attivita.trim(), persone: people().map(({ nome, email }) => ({ nome: nome.trim(), email: email.trim() })),
    servizi: form.servizi.map(service => ({ nome: service.nome.trim(), minuti: Number(service.minuti), prezzo: String(service.prezzo).trim(), chi: whoDoes(service).map(person => people().indexOf(person)) })),
    orari: form.orari.filter(day => day.aperto).map(({ giorno, apre, chiude, pausaDa, pausaA }) => ({ giorno, apre, chiude, pausaDa, pausaA })),
    calendario: form.calendario.trim(), codice: form.codice.trim(), ...(GUIDE.password ? { password: GUIDE.password } : {}) };
}
async function install() {
  const missing = firstOpen();
  if (missing >= 0) { goStep(missing); throw Object.assign(new Error('manca_qualcosa'), { code: 'manca_qualcosa' }); }
  await saveForm();
  try { await api('configura', setupBody()); }
  catch (error) { const step = STEPS.findIndex(item => item.id === error.data?.dove); if (step >= 0) goStep(step); throw error; }
  GUIDE.password = ''; GUIDE.state.password = true;
  await api('comodita', { automatico: GUIDE.form.automatico, icona: GUIDE.form.icona }).catch(error => toast(errorText(error), true));
  await startJob('prepara');
}

// ---- lavori lunghi: vanno avanti anche a pagina chiusa ----
const JOB_STEPS = {
  docker: ['Accendo Docker', 'Se si apre una finestra di Docker, accetta le condizioni.'], scarico: ['Scarico quello che manca', 'Dipende dalla tua linea: possono volerci diversi minuti.'],
  preparo: ['Monto synk su questo computer', 'È la parte più lunga, e si fa una volta sola.'], controllo: ['Controllo licenza, calendario e orari', 'Senza mandare niente fuori da questo computer.'], accendo: ['Accendo synk', 'Database, WhatsApp e dashboard.'],
};
const JOBS = { prepara: ['Sto preparando synk', ['docker', 'scarico', 'preparo', 'controllo', 'accendo']], avvia: ['Sto accendendo synk', ['docker', 'controllo', 'accendo']] };
const STUCK = {
  docker: 'Docker non si è acceso. Aprilo dal menu Start, aspetta che la balena vicino all’orologio stia ferma e riprova.', scarico: 'Non sono riuscito a scaricare tutto. Controlla Internet e riprova: riparte da dov’era.',
  preparo: 'Non sono riuscito a montare synk. Controlla Internet e lo spazio libero sul disco, poi riprova.', controllo: 'C’è qualcosa da sistemare prima di accendere.', accendo: 'synk non ha risposto in tempo. Riprova: spesso la seconda volta basta.',
};
const PROBLEMS = [[/Permesso di Windows/, 'Windows non ha dato il permesso, quindi i telefoni restano fuori. Riprova e rispondi Sì alla sua finestra.'], [/porte da 8787/, 'Le porte che uso per i telefoni sono tutte occupate da altri programmi. Riavvia il computer e riprova.'],
  [/intervento tecnico/, 'Un altro lavoro di synk è ancora in corso. Aspetta un minuto e riprova.'], [/riconciliare/, 'synk è fermo dopo un ripristino o un aggiornamento. Chiama l’assistenza per riattivarlo.'], [/altra cartella/, 'Su questo computer c’è già synk in un’altra cartella. Usa quella, o chiedi all’assistenza come spostarlo.'],
  [/interrotto/, 'Il lavoro si è fermato a metà, forse perché il computer si è spento. Riprova.'], [/Docker/, STUCK.docker]];
const problemText = job => PROBLEMS.find(([test]) => test.test(job.problema || ''))?.[1] || STUCK[job.passo] || 'Non ha funzionato. Riprova.';
/** aspetta la fine del lavoro, raccontando i passi a chi lo chiede */
async function followJob(tell = () => {}, still = () => true) {
  for (;;) {
    const { lavoro } = await api('lavoro');
    if (!still()) return null;
    tell(lavoro);
    if (!lavoro || lavoro.stato !== 'corre') return lavoro;
    await wait(1500);
  }
}
/** lavori brevi, da un pulsante: se va male l'errore torna a chi ha premuto */
async function quickJob(nome) {
  await api('lavoro', { nome });
  const job = await followJob();
  if (job?.stato !== 'fatto') throw new Error(problemText(job || {}));
  GUIDE.state = await api('stato');
  return job;
}
async function startJob(nome) { await api('lavoro', { nome }); await watchJob(nome); }
async function watchJob(nome) {
  const [title, list] = JOBS[nome], jobs = el('ol', { class: 'jobs' });
  $('side').hidden = true; where(title);
  page(el('h1', { text: title }), el('p', { class: 'lead', text: 'Va avanti da solo, anche se chiudi questa pagina. Quando è pronto apro la dashboard.' }), jobs);
  const view = GUIDE.view;
  const tell = job => { const now = list.indexOf(job?.passo); fill(jobs, list.map((id, i) => el('li', { class: job?.stato === 'fatto' || i < now ? 'is-done' : i === Math.max(now, 0) ? (job?.stato === 'fermo' ? 'is-stuck' : 'is-now') : null }, el('strong', { text: JOB_STEPS[id][0] }), i === Math.max(now, 0) && job?.stato === 'corre' && el('small', { text: JOB_STEPS[id][1] })))); };
  let job;
  try { job = await followJob(tell, () => GUIDE.view === view); }
  catch (error) { page(el('h1', { text: title }), el('p', { class: 'trouble', text: errorText(error) })); return; }
  if (GUIDE.view !== view) return;
  if (job?.stato === 'fatto') {
    where('synk è acceso');
    page(el('h1', { text: 'synk è acceso' }), el('p', { class: 'lead', text: 'Apro la dashboard…' }), el('div', { class: 'next' }, el('a', { class: 'as-button', href: DASHBOARD, text: 'Apri synk' })));
    await wait(1200); location.assign(DASHBOARD);
    return;
  }
  drawStuck(nome, job || {});
}
/** quale passo della guida sistema ogni controllo */
const FIX = { license: 'licenza', license_key: 'licenza', hwid: 'licenza', activation_policy: 'licenza', google_credentials: 'google', calendar_id: 'google', salon_config: 'attivita', dashboard_password: 'password' };
const CHECK_TAGS = { pass: ['A posto', 'is-good'], warn: ['Da provare', 'is-ask'], fail: ['Da sistemare', 'is-bad'] };
const checkRows = list => el('div', { class: 'rows' }, list.map(check => el('div', { class: 'row' }, el('strong', { text: check.label }), el('b', { class: `tag ${CHECK_TAGS[check.status]?.[1] ?? ''}`, text: CHECK_TAGS[check.status]?.[0] ?? 'Non so' }), el('small', { text: check.help }))));
function drawStuck(nome, job) {
  const bad = (job.controlli || []).filter(check => check.status === 'fail'), fix = !GUIDE.state.importata && STEPS.findIndex(step => step.id === FIX[bad[0]?.id]);
  where('Si è fermato');
  page(el('h1', { text: 'Si è fermato' }), el('p', { class: 'trouble', text: bad.length ? STUCK.controllo : problemText(job) }), bad.length > 0 && paper(checkRows(bad)),
    el('div', { class: 'next' }, fix > 0 && button('Sistema', () => goStep(fix), { class: 'primary' }), button('Riprova', () => startJob(nome), { class: fix > 0 ? '' : 'primary' }), GUIDE.state.importata ? button('Torna alla guida', home, { class: 'quiet' }) : !(fix > 0) && button('Rivedi i dati', () => goStep(1), { class: 'quiet' })),
    job.problema && el('details', {}, el('summary', { text: 'Per chi ti aiuta' }), el('p', { class: 'copy', text: `${job.passo || 'inizio'}: ${job.problema}` })));
}

// ---- synk e' installato: i comandi di questo computer ----
async function home() { GUIDE.state = await api('stato'); drawHome(); }
function drawHome() {
  const { state } = GUIDE, { telefoni } = state;
  $('side').hidden = true; where(state.acceso ? 'synk è acceso' : 'synk è spento');
  const phones = paper(), phonesNote = text => fill(phones, el('h2', { text: 'I telefoni di chi lavora qui' }), el('p', { text }), el('div', { class: 'actions' }, el('b', { class: 'tag is-ask', text: 'Un attimo' })));
  const phoneJob = (nome, busy, done) => async () => { phonesNote(busy); try { await quickJob(nome); toast(done); } finally { if (phones.isConnected) drawHome(); } };
  const ask = 'Windows ti chiede il permesso: rispondi Sì. Se non vedi la finestra, guarda la barra in basso.';
  fill(phones, el('div', { class: 'paper-head' }, el('h2', { text: 'I telefoni di chi lavora qui' }), telefoni.aperti && el('b', { class: `tag ${telefoni.indirizzo && !telefoni.pubblica ? 'is-good' : 'is-bad'}`, text: !telefoni.indirizzo ? 'Senza rete' : telefoni.pubblica ? 'Fermati da Windows' : 'Aperto' })),
    el('p', { text: !telefoni.aperti ? 'Ognuno vede la sua agenda dal suo telefono, sul Wi‑Fi dell’attività. Finché non lo apri, da fuori non entra nessuno.' : !telefoni.indirizzo ? 'Il computer non è collegato alla rete dell’attività. Collegalo e premi «Ricontrolla la rete».' :
      telefoni.pubblica ? 'Windows considera pubblica questa rete e ferma i telefoni. In Impostazioni di Windows, Rete e Internet, apri le proprietà della rete e scegli «Rete privata». Fallo solo sulla rete dell’attività.' : `Aperto su ${telefoni.indirizzo}. Il codice per ogni persona si fa dalla dashboard, in Attività, Squadra.` }),
    el('div', { class: 'actions' }, !telefoni.aperti ? button('Apri ai telefoni', phoneJob('telefoni-apri', ask, 'Ingresso aperto. Adesso collega i telefoni.'), { class: 'primary' }) : [state.acceso && el('a', { class: 'as-button', href: `${DASHBOARD}#attivita/squadra`, text: 'Collega un telefono' }), button('Ricontrolla la rete', phoneJob('rete', 'Guardo la rete…', 'Rete controllata.')), button('Chiudi ai telefoni', phoneJob('telefoni-chiudi', ask, 'Ingresso chiuso.'), { class: 'quiet' })]));
  const tick = (key, text) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: state[key], on: { async change(event) {
    const box = event.target, on = box.checked;
    box.disabled = true;
    try { await api('comodita', { [key]: on }); state[key] = on; toast('Fatto.'); } catch (error) { box.checked = !on; toast(errorText(error), true); } finally { box.disabled = false; }
  } } }), text);
  const secret = paper(el('h2', { text: 'La password della dashboard' }), el('p', { text: 'Guarda che non ci sia nessuno alle spalle.' }), el('div', { class: 'actions' }, button('Fammela vedere', async () => {
    const { password } = await api('password', {});
    fill(secret, el('h2', { text: 'La password della dashboard' }), el('p', {}, el('span', { class: 'copy secret', text: password })), el('div', { class: 'actions' }, button('Nascondi', drawHome)));
  })));
  const checks = paper(el('h2', { text: 'Controllo' }), el('p', { text: 'Guarda licenza, chiavi, calendario e orari senza mandare niente fuori da qui.' }), el('div', { class: 'actions' }, button('Controlla che sia tutto a posto', async () => { const job = await quickJob('controlla'); fill(checks, el('h2', { text: 'Controllo' }), checkRows(job.controlli)); })));
  page(state.sospesa && el('p', { class: 'trouble', text: 'L’agenda è sospesa dopo un ripristino. Chiama l’assistenza per riattivarla.' }),
    el('div', { class: 'power' }, el('div', {}, el('h1', { text: state.acceso ? 'synk è acceso' : 'synk è spento' }), el('p', { text: state.acceso ? 'Lavora in sottofondo. Puoi chiudere questa pagina.' : 'Finché è spento nessuno risponde su WhatsApp.' })),
      el('div', { class: 'next' }, state.acceso ? el('a', { class: 'as-button primary', href: DASHBOARD, text: 'Apri synk' }) : button('Accendi synk', () => startJob('avvia'), { class: 'primary' }),
        state.acceso && button('Spegni', () => confirmSheet('Spegni synk?', 'Finché non lo riaccendi nessuno risponde su WhatsApp e i telefoni non vedono l’agenda. Appuntamenti e clienti restano.', 'Spegni', async () => { closeSheet(); toast('Lo sto spegnendo…'); await quickJob('spegni'); drawHome(); }), { class: 'quiet' }))),
    el('div', { class: 'sheets' }, phones, paper(el('h2', { text: 'Su questo computer' }), tick('automatico', 'Accendi synk quando accendo il computer'), tick('icona', 'Tieni synk sul desktop')), checks, secret));
}
/** configurato in altro modo, o lasciato a meta': manca solo accendere */
function drawResume() {
  $('side').hidden = true; where('Quasi pronto');
  page(el('h1', { text: 'I dati ci sono già' }), el('p', { class: 'lead', text: 'Squadra, orari, licenza e calendario sono su questo computer: manca solo accendere.' }),
    el('div', { class: 'next' }, button('Prepara e accendi synk', () => startJob('prepara'), { class: 'primary' }), button('Rifai i passi', () => goStep(0), { class: 'quiet' })));
}

async function begin() {
  const given = new URLSearchParams(location.hash.slice(1));
  // La chiave non resta nell'indirizzo: cosi' non finisce nella cronologia o in una foto dello schermo.
  if (given.get('k')) { sessionStorage.setItem('synk.guida', given.get('k')); history.replaceState(null, '', '/'); }
  GUIDE.key = sessionStorage.getItem('synk.guida') || '';
  try { GUIDE.state = await api('stato'); }
  catch (error) { page(el('h1', { text: 'La guida è chiusa' }), el('p', { class: 'lead', text: errorText(error) })); return; }
  const { state } = GUIDE, job = state.lavoro;
  GUIDE.form = readForm(state);
  if (job?.stato === 'corre' && JOBS[job.nome]) await watchJob(job.nome);
  else if (state.importata) { if (given.has('accendi') && !state.acceso && !state.sospesa) await startJob('avvia'); else drawHome(); }
  else if (job?.stato === 'fermo' && job.nome === 'prepara') drawStuck('prepara', job);
  else if (state.pronta && !state.bozza) drawResume();
  else {
    // Si riprende da dove si era: i primi passi sono gia' a posto se Docker e' acceso.
    if (GUIDE.form.passo > 0) GUIDE.docker = (await api('docker', {})).docker;
    const open = firstOpen();
    goStep(Math.min(GUIDE.form.passo, open < 0 ? STEPS.length - 1 : open));
  }
}
document.addEventListener('DOMContentLoaded', () => {
  // Un file lasciato fuori dal riquadro non deve far uscire dalla pagina.
  for (const name of ['dragover', 'drop']) document.addEventListener(name, event => event.preventDefault());
  void begin().catch(error => toast(errorText(error), true));
});
