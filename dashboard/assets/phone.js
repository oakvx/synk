'use strict';
/* synk sul telefono: ognuno la sua agenda. chi vede cosa lo decide il computer, qui si mostra e basta */

Object.assign(ERRORS, {
  phone_not_connected: 'Questo telefono non è collegato. Fatti mostrare il QR sul computer e inquadralo.',
  invite_expired: 'Questo invito non vale più: dura dieci minuti e va bene per un telefono solo. Fatti mostrare un QR nuovo.',
  invite_wrong: 'Il codice ha otto fra lettere e numeri, come ABCD-2345.',
  invite_wait: 'Troppi codici sbagliati. Aspetta dieci minuti, oppure inquadra il QR.',
  only_from_here: 'synk si apre solo dal Wi‑Fi dell’attività.', origin_not_allowed: 'Riapri la pagina e riprova.',
  not_your_agenda: 'Questo appuntamento è di un altro: può cambiarlo chi vede tutta l’agenda.',
  approval_not_allowed: 'A questa richiesta risponde chi vede tutta l’agenda.',
  client_not_ready: 'WhatsApp non è collegato sul computer. Riprova più tardi.',
  team_code_wrong: 'Il codice non è quello. Riguarda il messaggio su WhatsApp.', team_code_expired: 'Il codice non vale più. Fattene mandare un altro.',
  team_code_wait: 'Te ne ho già mandati tre. Aspetta dieci minuti e riprova.', team_phone_is_bot: 'Questo è il numero con cui synk scrive ai clienti: metti il tuo.',
  calendar_reconciliation_required: 'L’agenda è sospesa per un controllo: avvisa chi sta al computer.',
  calendar_link_requires_review: 'Questo appuntamento non è collegato a Google Calendar: avvisa chi sta al computer.',
  appointment_changed_reload: 'Nel frattempo è cambiato. Ho ricaricato l’agenda: riapri e riprova.',
  professional_unavailable: 'Quel giorno risulta assente.', bot_non_disponibile: 'synk sul computer non risponde. Riprova fra un minuto.',
});
const ROLES = {
  operatore: ['Vedi la tua agenda.', 'Segni, sposti e disdici i tuoi appuntamenti.'],
  banco: ['Vedi l’agenda di tutti.', 'Segni e sposti per tutti, e rispondi alle richieste che aspettano un sì.'],
  titolare: ['Vedi l’agenda di tutti.', 'Segni e sposti per tutti, e rispondi alle richieste che aspettano un sì.'],
};
const NEWS_FOR = {
  operatore: 'gli appuntamenti nuovi, spostati o disdetti nella tua agenda',
  banco: 'le richieste da confermare, i clienti che vogliono parlare con una persona, le disdette e gli spostamenti',
  titolare: 'le richieste da confermare, i clienti che vogliono parlare con una persona e i problemi con Google Calendar',
};
const STATUS = { pending: 'Aspetta un sì', completed: 'Fatto', no_show: 'Non è venuto' };
const Phone = { me: null, page: 'agenda', day: isoDay(), who: null, rows: [], catalog: null, maintenance: false, sequence: 0 };

const api = (route, options = {}) => request(`/?r=${route}${options.query ? `&${new URLSearchParams(options.query)}` : ''}`, { ...options, headers: { 'X-Synk-Phone': '1' } });
const send = (route, body = {}) => api(route, { method: 'POST', body });
const wide = () => Phone.me.role !== 'operatore';
const isOpen = row => row.status === 'confirmed' || row.status === 'pending';
const isPast = row => row.status === 'completed' || new Date(row.end) <= new Date();
const first = name => String(name || '').split(' ')[0];
/** un pulsante con dentro piu' righe */
const tap = (work, props, ...content) => fill(button('', work, props), ...content);

// ---- ingresso: si arriva dal QR (#c=...) oppure scrivendo il codice ----
const door = (...content) => fill($('page'), el('div', { class: 'phone-door' }, el('img', { src: '/assets/synk.svg', alt: 'synk', width: 480, height: 205 }), ...content));
function showDoor(error) {
  Phone.me = null;
  $('island').hidden = $('book').hidden = true;
  closeSheet();
  const code = el('input', { id: 'doorCode', maxLength: 9, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, placeholder: 'ABCD-2345', 'aria-label': 'Codice scritto sotto il QR' });
  const enter = el('button', { type: 'submit', text: 'Entra' });
  const form = el('form', {}, error && el('p', { class: 'error', role: 'alert', text: error }), el('div', { class: 'pill' }, code, enter), el('p', { class: 'note', text: 'Il codice è scritto sotto il QR.' }));
  form.addEventListener('submit', event => { event.preventDefault(); void act(enter, () => join({ code: code.value })); });
  door(el('h1', { text: 'Collega il telefono' }), el('p', { text: 'Sul computer apri Attività, Squadra e premi «Collega un telefono». Poi inquadra il QR con la fotocamera.' }), form);
}
async function join(invite) {
  try { Phone.me = await send('join', invite); } catch (error) { showDoor(errorText(error)); return; }
  Phone.catalog = null;
  Phone.who = null;
  door(el('h1', { text: `Ciao ${first(Phone.me.name)}` }), el('p', {}, el('strong', { text: ROLES[Phone.me.role][0] }), ` ${ROLES[Phone.me.role][1]}`),
    el('p', { class: 'note', text: 'Aggiungi questa pagina alla schermata Home: la ritrovi con un tocco quando sei sul Wi‑Fi dell’attività.' }),
    button('Apri l’agenda', start, { class: 'primary' }));
}
async function start() {
  $('island').hidden = false;
  if (Phone.who === null && Phone.me.professionalId) Phone.who = Phone.me.professionalId;
  drawUnread();
  await show(location.hash.slice(1));
}
async function show(page) {
  if (!Phone.me) return;
  Phone.page = SCREENS[page] ? page : 'agenda';
  for (const link of document.querySelectorAll('#island [data-page]')) {
    if (link.dataset.page === Phone.page) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  }
  $('book').hidden = Phone.page !== 'agenda';
  window.scrollTo?.(0, 0);
  await safely(SCREENS[Phone.page]);
}
/** il telefono scollegato dal computer torna all'ingresso; senza rete si dice, senza far finta che l'agenda sia fresca */
async function safely(work) {
  try { await work(); $('offline').hidden = true; }
  catch (error) {
    if (error.code === 'phone_not_connected') { showDoor(errorText(error)); return; }
    $('offline').textContent = error.code ? errorText(error) : 'Non raggiungo synk. Controlla di essere sul Wi‑Fi dell’attività e che il computer sia acceso. Quello che vedi può essere vecchio.';
    $('offline').hidden = false;
  }
}
function drawUnread() {
  const count = Phone.me.unread;
  $('navNews').hidden = !count;
  $('navNews').textContent = count > 99 ? '99+' : count;
  $('navNews').title = count === 1 ? '1 novità da leggere' : `${count} novità da leggere`;
  islandFit();
}
/** ogni dieci secondi si chiede solo "e' cambiato qualcosa?": l'agenda si riscarica se si' */
async function pulse() {
  if (!Phone.me || document.hidden) return;
  await safely(async () => {
    const before = Phone.me.stamp;
    Phone.me = await api('me');
    drawUnread();
    if (Phone.me.stamp !== before && Phone.page !== 'io' && !$('sheet').open) await SCREENS[Phone.page]();
  });
}

// ---- agenda ----
async function loadAgenda() {
  const sequence = ++Phone.sequence, monday = mondayOf(Phone.day);
  const [data, catalog] = await Promise.all([api('agenda', { query: { from: monday, to: addDays(monday, 6) } }), Phone.catalog || api('catalog')]);
  if (sequence !== Phone.sequence || !Phone.me) return;
  Object.assign(Phone, { catalog, maintenance: data.maintenance, rows: data.appointments.filter(row => isOpen(row) || STATUS[row.status]) });
  if (Phone.page === 'agenda') drawAgenda();
  // finche' google calendar non ha confermato non si puo' modificare: si ricontrolla presto
  clearTimeout(Phone.follow);
  if (Phone.rows.some(row => row.google === 'pending')) Phone.follow = setTimeout(() => { if (Phone.page === 'agenda' && !$('sheet').open) void safely(loadAgenda); }, 6000);
}
const reload = () => safely(loadAgenda);
const shown = iso => Phone.rows.filter(row => isoDay(row.start) === iso && (!Phone.who || !wide() || row.professionalId === Phone.who));
const howMany = count => (count === 1 ? '1 appuntamento' : `${count} appuntamenti`);
function drawAgenda() {
  const iso = Phone.day, today = isoDay(), monday = mondayOf(iso), rows = shown(iso);
  const go = day => { const near = mondayOf(day) === monday; Phone.day = day; if (near) drawAgenda(); else return reload(); return undefined; };
  const left = rows.filter(row => isOpen(row) && !isPast(row)).length;
  const say = !rows.length ? 'Niente in agenda' : iso !== today ? howMany(rows.length) : left ? `${left} da fare` : 'Per oggi è tutto fatto';
  const now = iso === today ? rows.findIndex(row => !isPast(row)) : -1;
  const [weekday, ...date] = longDay(iso).split(' ');
  fill($('page'),
    el('header', { class: 'phone-head' }, el('h1', {}, el('span', { text: iso === today ? 'Oggi' : weekday }), el('span', { text: iso === today ? longDay(iso).toLowerCase() : date.join(' ') })), el('p', { text: say })),
    el('div', { class: 'phone-days' }, button('‹', () => go(addDays(iso, -7)), { class: 'step', 'aria-label': 'Settimana precedente' }),
      Array.from({ length: 7 }, (_, index) => addDays(monday, index)).map(day => tap(() => go(day), { class: `week-day${day === today ? ' is-today' : ''}`, 'aria-pressed': String(day === iso), 'aria-label': `${longDay(day)}, ${howMany(shown(day).length)}` },
        el('span', { class: 'week-name', text: FORMATS.weekday.format(noon(day)).slice(0, 3) }), el('strong', { text: Number(day.slice(8)) }), el('i', { class: `dot${shown(day).length ? '' : ' is-empty'}` }))),
      button('›', () => go(addDays(iso, 7)), { class: 'step', 'aria-label': 'Settimana successiva' })),
    iso !== today && button('Torna a oggi', () => go(today), { class: 'quiet phone-today' }),
    wide() && Phone.catalog.people.length > 1 && el('div', { class: 'phone-who', role: 'group', 'aria-label': 'Di chi' }, [{ id: 0, name: 'Tutti' }, ...Phone.catalog.people].map(person => {
      const input = el('input', { type: 'radio', name: 'who', checked: person.id === Phone.who || (!person.id && !Phone.who) });
      input.addEventListener('change', () => { Phone.who = person.id; drawAgenda(); });
      return el('label', { class: 'choice' }, input, el('span', { text: first(person.name) }));
    })),
    el('div', { class: 'phone-list' }, rows.map((row, index) => [index === now && index > 0 && el('p', { class: 'phone-now', text: `Adesso, ${time(new Date())}` }), line(row)])));
}
function line(row) {
  const state = row.status === 'no_show' ? ' is-over is-missed' : row.status === 'pending' ? ' is-ask' : isPast(row) ? ' is-over' : ['attention', 'unbound'].includes(row.google) ? ' is-alert' : '';
  return el('div', { class: 'phone-line' }, el('time', {}, time(row.start), el('small', { text: time(row.end) })),
    tap(() => openRow(row), { class: `slip${state}`, 'aria-label': [time(row.start), row.clientName, row.services, STATUS[row.status]].filter(Boolean).join(', ') },
      el('strong', { text: row.clientName }), el('span', { text: row.services }), wide() && !Phone.who && el('span', { text: `con ${first(row.professionalName)}` }), (row.status === 'pending' || row.status === 'no_show') && el('span', { text: STATUS[row.status] })));
}

// ---- un appuntamento ----
async function change(row, status) {
  try { await send('status', { id: row.id, updatedAt: row.updatedAt, status }); }
  catch (error) { if (error.code === 'appointment_changed_reload') { closeSheet(); await reload(); } throw error; }
}
/** l'appuntamento e' gia' a posto: se WhatsApp non va, manca solo il messaggio */
async function tell(id, name, kind, done) {
  try { await send('tell', { id, kind }); toast(`${done} ${first(name)} riceve un messaggio.`); }
  catch (error) { toast(`${done} Il messaggio però non è partito. ${errorText(error)}`, true); }
}
function openRow(row) {
  const started = new Date(row.start) <= new Date(), ask = row.status === 'pending', locked = row.google !== 'synced' || Phone.maintenance;
  const phone = wide() && row.clientPhone, minutes = Math.round((new Date(row.end) - new Date(row.start)) / 60000);
  const finish = (status, said) => async () => { await change(row, status); closeSheet(); toast(said); await reload(); };
  const answer = yes => async () => { await change(row, yes ? 'confirmed' : 'cancelled'); closeSheet(); await tell(row.id, row.clientName, yes ? 'accepted' : 'declined', yes ? 'Confermato.' : 'Tolto dall’agenda.'); await reload(); };
  const cancel = say => async () => { await change(row, 'cancelled'); closeSheet(); if (say) await tell(row.id, row.clientName, 'cancelled', 'Disdetto.'); else toast('Disdetto.'); await reload(); };
  const askCancel = () => openSheet('Disdire?', el('p', { text: `${row.clientName}, ${longDay(isoDay(row.start)).toLowerCase()} alle ${time(row.start)}.` }), el('div', { class: 'actions' },
    row.clientPhone && button('Disdici e avvisa', cancel(true), { class: 'danger' }), button(row.clientPhone ? 'Disdici senza avvisare' : 'Disdici', cancel(false), row.clientPhone ? {} : { class: 'danger' }), button('Lascia così', closeSheet, { class: 'quiet' })));
  const actions = [];
  if (isOpen(row) && ask && !started && wide()) actions.push(button('Va bene', answer(true), { class: 'primary', disabled: locked }), button('Non posso', answer(false), { disabled: locked }));
  if (isOpen(row) && started) actions.push(!ask && button('Fatto', finish('completed', 'Fatto.'), { class: 'primary', disabled: locked }), button('Non è venuto', finish('no_show', 'Segnato: non è venuto.'), { disabled: locked }));
  if (isOpen(row) && !started && !ask) actions.push(button('Sposta o modifica', () => openForm(row), { class: 'primary', disabled: locked }), button('Disdici', askCancel, { disabled: locked }));
  if (phone) actions.push(el('a', { class: 'as-button', href: `tel:+${phone}`, text: 'Chiama' }));
  const note = !isOpen(row) ? null : row.google === 'pending' ? 'Sto aggiornando Google Calendar: fra qualche secondo potrai modificarlo.' : row.google !== 'synced' ? ERRORS.calendar_link_requires_review : ask && !wide() ? ERRORS.approval_not_allowed : null;
  openSheet(row.clientName, el('dl', { class: 'facts' }, [['Quando', `${longDay(isoDay(row.start))}, ${time(row.start)}–${time(row.end)} (${duration(minutes)})`], ['Servizio', row.services], wide() && ['Con', row.professionalName],
    row.clientPhone && ['Telefono', wide() ? phoneLabel(row.clientPhone) : row.clientPhone], STATUS[row.status] && ['Stato', STATUS[row.status]]].filter(Boolean).map(([label, value]) => [el('dt', { text: label }), el('dd', { text: value })])),
  note && el('p', { class: 'note', text: note }), el('div', { class: 'actions' }, actions));
}

// ---- segna o sposta ----
const minutesOfSkill = (person, service) => Phone.catalog.skills.find(skill => skill.professionalId === Number(person) && skill.serviceId === service)?.minutes || 0;
async function openForm(row = null) {
  Phone.catalog = await api('catalog');
  const people = Phone.catalog.people, form = { client: row ? { id: row.clientId, name: row.clientName } : null, services: row ? row.serviceIds.map(Number) : [] };
  if (!people.length) throw new Error('In agenda non c’è ancora nessuno: la squadra si prepara sul computer.');
  const who = options(el('select', { id: 'formWho', required: true }), people, 'id', 'name', people.length > 1 ? 'Scegli' : undefined);
  const chosen = row?.professionalId || Phone.who || (people.length === 1 ? people[0].id : null);
  if (people.some(person => person.id === chosen)) who.value = String(chosen);
  const day = el('input', { id: 'formDay', type: 'date', required: true, min: isoDay(), value: row ? isoDay(row.start) : Phone.day < isoDay() ? isoDay() : Phone.day });
  const at = el('input', { id: 'formTime', type: 'time', required: true, step: 300, value: row ? time(row.start) : '' });
  const clientBox = el('div'), serviceBox = el('div', { class: 'choices' }), total = el('p', { class: 'note', 'aria-live': 'polite' }), save = el('button', { type: 'submit', class: 'primary', text: row ? 'Salva' : 'Segna' });

  const drawTotal = () => { const minutes = form.services.reduce((sum, id) => sum + minutesOfSkill(who.value, id), 0); total.textContent = !minutes ? '' : `Dura ${duration(minutes)}${at.value ? `, finisce alle ${clock(toMinutes(at.value) + minutes)}` : ''}.`; };
  const drawServices = () => {
    const able = Phone.catalog.services.filter(service => (who.value ? minutesOfSkill(who.value, service.id) : people.some(person => minutesOfSkill(person.id, service.id))));
    form.services = form.services.filter(id => able.some(service => service.id === id));
    fill(serviceBox, able.map(service => {
      const box = el('input', { type: 'checkbox', checked: form.services.includes(service.id) });
      box.addEventListener('change', () => {
        if (box.checked && form.services.length >= 6) { box.checked = false; toast('Al massimo 6 servizi per appuntamento.', true); return; }
        form.services = box.checked ? [...form.services, service.id] : form.services.filter(id => id !== service.id);
        for (const option of who.options) if (option.value) option.disabled = form.services.some(id => !minutesOfSkill(option.value, id));
        drawTotal();
      });
      return el('label', { class: 'choice' }, box, el('span', { text: service.name }));
    }), !able.length && empty('Nessun servizio da segnare: si abilitano sul computer, in Attività, Squadra.'));
    drawTotal();
  };
  const pick = client => { form.client = client; drawClient(); };
  const drawClient = () => {
    if (form.client) { fill(clientBox, el('p', { class: 'chosen' }, el('strong', { text: form.client.name }), form.client.phone && ` ${wide() ? phoneLabel(form.client.phone) : form.client.phone} `, button('Cambia', () => pick(null), { class: 'quiet' }))); return; }
    const search = el('input', { id: 'formClient', type: 'search', maxLength: 80, autocomplete: 'off', placeholder: 'Nome o telefono' }), results = el('div', { class: 'rows picker' });
    let sequence = 0, timer;
    const look = async () => {
      const mine = ++sequence, text = search.value.trim(), { clients } = text.length < 2 ? { clients: [] } : await api('clients', { query: { q: text } });
      if (mine !== sequence) return;
      fill(results, clients.map(client => tap(() => pick(client), { class: 'row' }, el('strong', { text: client.name }), el('small', { text: (wide() ? phoneLabel(client.phone) : client.phone) || '' }))),
        text.length > 1 && button(/^[+\d\s]+$/.test(text) ? 'Nuovo cliente' : `Nuovo cliente: ${text}`, () => drawNew(text), { class: 'row row-new' }));
    };
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => void act(null, look), 220); });
    fill(clientBox, field('Cliente', search), results);
  };
  const drawNew = text => {
    const isPhone = /^[+\d\s]+$/.test(text), name = el('input', { maxLength: 120, value: isPhone ? '' : text }), phone = el('input', { type: 'tel', maxLength: 40, value: isPhone ? text : '', placeholder: '333 123 4567' });
    fill(clientBox, field('Nome e cognome', name), field('Telefono', phone, 'Serve per mandargli conferme e promemoria.'), el('div', { class: 'actions' }, button('Aggiungi cliente', async () => {
      try { const saved = await send('client', { name: name.value, phone: phone.value }); pick({ id: Number(saved.id), name: name.value.trim() }); }
      catch (error) { if (error.code !== 'client_phone_exists') throw error; pick({ id: Number(error.data.client.id), name: error.data.client.name }); toast(`Quel numero è già di ${error.data.client.name}: l’ho scelto io.`); }
    }), button('Torna alla ricerca', drawClient, { class: 'quiet' })));
  };
  const submit = async () => {
    if (!form.client) throw new Error('Scegli il cliente.');
    if (!form.services.length) throw new Error('Scegli almeno un servizio.');
    const moved = row && (isoDay(row.start) !== day.value || time(row.start) !== at.value) && row.clientPhone && form.client.id === row.clientId;
    let saved;
    try { saved = await send('save', { ...(row ? { id: row.id, updatedAt: row.updatedAt } : {}), clientId: form.client.id, professionalId: Number(who.value), serviceIds: form.services, startTime: `${day.value}T${at.value}` }); }
    catch (error) { if (error.code === 'appointment_changed_reload') { closeSheet(); await reload(); } throw error; }
    Phone.day = day.value;
    if (Phone.who && Phone.who !== Number(who.value)) Phone.who = 0;
    closeSheet();
    toast(row ? 'Modificato.' : `${form.client.name}, ${day.value === isoDay() ? 'oggi' : FORMATS.short.format(noon(day.value))} alle ${at.value}`);
    await reload();
    if (moved) openSheet('Avviso su WhatsApp?', el('p', { text: `${row.clientName} non sa ancora del nuovo orario: ${longDay(day.value).toLowerCase()} alle ${at.value}.` }), el('div', { class: 'actions' },
      button('Avvisa', async () => { closeSheet(); await tell(saved.id, row.clientName, 'moved', 'Spostato.'); }, { class: 'primary' }), button('Non serve', closeSheet)));
  };
  const node = el('form', { class: 'form' }, clientBox, people.length > 1 && field('Con chi', who), el('fieldset', { class: 'field' }, el('legend', { text: 'Servizi' }), serviceBox), el('div', { class: 'field-row' }, field('Giorno', day), field('Ora', at)), total, el('div', { class: 'actions' }, save));
  node.addEventListener('submit', event => { event.preventDefault(); void act(save, submit); });
  who.addEventListener('change', drawServices);
  at.addEventListener('input', drawTotal);
  openSheet(row ? 'Sposta o modifica' : 'Chi viene?', node);
  drawClient(); drawServices();
  for (const option of who.options) if (option.value) option.disabled = form.services.some(id => !minutesOfSkill(option.value, id));
}

// ---- novita' ----
function newsText(item) {
  const who = item.clientName || item.chatName || 'Un cliente', whose = wide() && item.professionalName ? ` con ${first(item.professionalName)}` : '';
  const when = value => (value ? `${FORMATS.short.format(new Date(value))} alle ${time(value)}` : '');
  return {
    created: ['Nuovo appuntamento', `${who}${whose}, ${when(item.start)}`], requested: ['Aspetta un sì', `${who}${whose}, ${when(item.start)}`],
    confirmed: ['Confermato', `${who}${whose}, ${when(item.start)}`], declined: ['Richiesta tolta', `${who}${whose}, ${when(item.start)}`],
    moved: item.goneAway ? ['Non è più nella tua agenda', `${who}, ${when(item.previousStart || item.start)}`] : ['Spostato', `${who}${whose}, ora ${when(item.start)}`],
    changed: ['Modificato', `${who}${whose}, ${when(item.start)}`], cancelled: ['Disdetto', `${who}${whose}, ${when(item.start)}`],
    person_wanted: ['Vuole parlare con una persona', `${who}. Rispondi dal telefono dell’attività o dal computer.`], calendar_problem: ['Google Calendar da controllare', 'Una modifica non è arrivata. Guarda sul computer in Impostazioni.'],
  }[item.kind] || ['Novità', who];
}
const byWhom = item => (item.source === 'whatsapp' ? 'da WhatsApp' : item.source === 'google' ? 'da Google Calendar' : item.by ? `da ${first(item.by)}` : 'dal computer');
async function loadNews() {
  const { news, seen } = await api('news');
  if (Phone.page !== 'novita') return;
  const go = item => async () => { Phone.day = isoDay(item.start); if (wide()) Phone.who = 0; location.hash = 'agenda'; };
  fill($('page'), el('header', { class: 'phone-head' }, el('h1', { text: 'Novità' })), el('div', { class: 'rows phone-news' }, news.map(item => {
    const [title, text] = newsText(item), content = [el('strong', { text: title }), el('time', { text: isoDay(item.at) === isoDay() ? time(item.at) : FORMATS.short.format(new Date(item.at)) }), el('small', { text }), el('small', { class: 'phone-by', text: byWhom(item) })], fresh = item.id > seen ? ' is-fresh' : '';
    return item.start && !item.goneAway && item.kind !== 'cancelled' && item.kind !== 'declined' ? tap(go(item), { class: `row${fresh}` }, content) : el('div', { class: `row${fresh}` }, content);
  }), !news.length && empty(`Qui trovi ${NEWS_FOR[Phone.me.role]}.`)));
  if (news.length && news[0].id > seen) { await send('seen', { id: news[0].id }); Phone.me.unread = 0; drawUnread(); }
}

// ---- io: avvisi e telefono ----
function loadMe() {
  const { me } = Phone, alerts = el('article', { class: 'paper' });
  const drawAlerts = () => fill(alerts, el('h2', { text: 'Avvisi su WhatsApp' }),
    me.alerts ? [el('p', {}, 'Ti scrivo al numero ', el('strong', { text: me.alerts }), ` per ${NEWS_FOR[me.role]}. Mai di notte.`), el('div', { class: 'actions' }, button('Cambia numero', askPhone), button('Spegni gli avvisi', async () => { await send('alerts-off'); me.alerts = null; drawAlerts(); toast('Avvisi spenti.'); }, { class: 'quiet' }))] :
      [el('p', { text: `synk può scriverti per ${NEWS_FOR[me.role]}. Mai di notte, e arrivano anche quando non sei sul Wi‑Fi dell’attività.` }), el('div', { class: 'actions' }, button('Accendi gli avvisi', askPhone, { class: 'primary' }))]);
  const askPhone = () => {
    const phone = el('input', { id: 'myPhone', type: 'tel', required: true, maxLength: 40, autocomplete: 'tel', placeholder: '333 123 4567' }), go = el('button', { type: 'submit', class: 'primary', text: 'Mandami il codice' });
    const form = el('form', { class: 'form' }, field('Il tuo WhatsApp', phone, 'Ti mando un codice per controllare che sia il tuo.'), el('div', { class: 'actions' }, go));
    form.addEventListener('submit', event => { event.preventDefault(); void act(go, async () => { await send('alerts', { phone: phone.value }); askCode(phone.value); }); });
    openSheet('Avvisi su WhatsApp', form);
  };
  const askCode = phone => {
    const code = el('input', { id: 'myCode', class: 'code-input', inputMode: 'numeric', autocomplete: 'one-time-code', required: true, maxLength: 7 }), go = el('button', { type: 'submit', class: 'primary', text: 'Conferma' });
    const form = el('form', { class: 'form' }, field('Codice', code, `Sei numeri, li trovi su WhatsApp al ${phone}.`), el('div', { class: 'actions' }, go, button('Il numero è un altro', askPhone, { class: 'quiet' })));
    form.addEventListener('submit', event => { event.preventDefault(); void act(go, async () => { await send('alerts-code', { code: code.value }); Phone.me = await api('me'); closeSheet(); toast('Avvisi accesi.'); loadMe(); }); });
    openSheet('Scrivi il codice', form);
  };
  drawAlerts();
  const theme = el('div', { class: 'choices' }, [['chiaro', 'Chiaro'], ['scuro', 'Scuro'], ['auto', 'Come il telefono']].map(([value, label]) => {
    const input = el('input', { type: 'radio', name: 'theme', checked: (document.documentElement.dataset.theme || 'chiaro') === value });
    input.addEventListener('change', () => { document.documentElement.dataset.theme = value; try { localStorage.setItem('synk.theme', value); } catch { /* vale finche' la pagina e' aperta */ } });
    return el('label', { class: 'choice' }, input, el('span', { text: label }));
  }));
  fill($('page'), el('header', { class: 'phone-head' }, el('h1', { text: me.name }), el('p', { text: [me.salon, ROLES[me.role][0]].filter(Boolean).join('. ') })), alerts,
    el('article', { class: 'paper' }, el('h2', { text: 'Questo telefono' }), el('fieldset', { class: 'field' }, el('legend', { text: 'Colori' }), theme),
      el('p', { class: 'note', text: 'synk si apre solo sul Wi‑Fi dell’attività, con il computer acceso. Se non lo usi per un mese si scollega da solo.' }),
      el('div', { class: 'actions' }, button('Scollega questo telefono', () => confirmSheet('Scollegare il telefono?', 'Per rientrare servirà un QR nuovo dal computer. Gli avvisi su WhatsApp restano accesi finché non li spegni.', 'Scollega', async () => { await send('leave'); showDoor(); })))));
}

const SCREENS = { agenda: loadAgenda, novita: loadNews, io: async () => { Phone.me = await api('me'); drawUnread(); loadMe(); } };
document.addEventListener('DOMContentLoaded', async () => {
  $('book').addEventListener('click', event => void act(event.currentTarget, () => openForm()));
  $('sheet').addEventListener('click', event => { if (event.target === $('sheet')) closeSheet(); });
  const invite = location.hash.match(/^#c=([a-f0-9]{32})$/)?.[1];
  // l'invito sparisce subito dall'indirizzo: non resta nella cronologia ne' in un preferito
  if (invite) history.replaceState(null, '', '/');
  window.addEventListener('hashchange', () => { const code = location.hash.match(/^#c=([a-f0-9]{32})$/)?.[1]; if (code) { history.replaceState(null, '', '/'); void join({ token: code }); } else void show(location.hash.slice(1)); });
  setInterval(() => void pulse(), 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (Phone.day < isoDay() && Phone.leftOn && Phone.leftOn < isoDay()) Phone.day = isoDay(); void pulse(); } else Phone.leftOn = isoDay(); });
  if (invite) { await join({ token: invite }); return; }
  try { Phone.me = await api('me'); }
  catch (error) { showDoor(error.code === 'phone_not_connected' ? null : errorText(error)); return; }
  await start();
});
