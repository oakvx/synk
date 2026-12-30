'use strict';
/* squadra: chi lavora qui, che cosa vede dal suo telefono, quali telefoni sono collegati e chi ha fatto cosa */

const ROLES = [['operatore', 'Vede la sua agenda'], ['banco', 'Vede l’agenda di tutti e risponde alle richieste'], ['titolare', 'Come il banco, e sa se Google Calendar ha problemi']];
const roleSelect = value => { const select = options(el('select'), ROLES.map(([id, label]) => ({ id, label })), 'id', 'label'); select.value = value; return select; };
const roleText = role => ROLES.find(([id]) => id === role)?.[1] || '';
const seenAt = value => (isoDay(value) === isoDay() ? `oggi alle ${time(value)}` : FORMATS.short.format(new Date(value)));
const safeQr = qr => typeof qr === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(qr);
/** il wi-fi scritto per il QR resta in questa pagina: non si salva da nessuna parte */
const Wifi = { name: '', password: '' };

async function teamTab() {
  const [team, { events }] = await Promise.all([db('db_team'), db('db_agenda_log')]);
  APP.team = team;
  return el('div', { class: 'stack' },
    el('div', { class: 'actions' }, button('Aggiungi persona', () => proSheet(null), { class: 'primary' }), button('Aggiungi chi sta al banco', () => deskSheet(null))),
    team.mode === null && team.people.length > 0 && el('article', { class: 'paper' }, askTeam()),
    team.people.length ? el('div', { class: 'people' }, team.people.map(personCard)) : empty('Aggiungi chi lavora con te.'),
    events?.length > 0 && el('article', { class: 'paper' }, el('h2', { text: 'Ultime mosse' }), el('div', { class: 'rows' }, events.map(moveRow))));
}
const askTeam = (after = () => loadBusiness()) => [el('h2', { text: 'Lavorate in più di uno?' }), el('p', { text: 'Ognuno può vedere la sua agenda dal suo telefono, e ricevere gli avvisi che lo riguardano.' }),
  el('div', { class: 'actions' }, button('Siamo in più', async () => { await saveStart({ mode: 'squadra' }); await after(); }, { class: 'primary' }), button('Lavoro da solo', async () => { await saveStart({ mode: 'solo' }); await after(); }))];
async function saveStart(body) { await db('db_start_save', { method: 'POST', body }); if (APP.team) Object.assign(APP.team, body.mode ? { mode: body.mode } : {}, body.done ? { guideDone: true } : {}); }

function personCard(person) {
  const pro = person.professionalId && APP.catalog.professionals.find(row => Number(row.professional_id) === person.professionalId);
  const services = !pro ? [] : APP.catalog.assignments.filter(link => Number(link.professional_id) === person.professionalId)
    .map(link => APP.catalog.services.find(service => Number(service.service_id) === Number(link.service_id))?.service_name).filter(Boolean);
  const off = String(pro?.days_off || '').split(',').filter(Boolean).map(day => DAY_NAMES[day - 1]);
  const note = pro ? [person.active ? '' : 'Non lavora più qui.', off.length ? `Non c’è: ${off.join(', ')}.` : '', pro.email || 'Manca l’email del calendario.'] : ['Non ha un’agenda sua.'];
  return el('article', { class: `paper person${person.active ? '' : ' is-off'}` }, el('h2', { text: person.name }),
    pro && el('p', { text: services.length ? services.join(', ') : 'Nessun servizio abilitato: non può ricevere prenotazioni.' }), el('p', { class: 'note', text: note.filter(Boolean).join(' ') }),
    person.active && phoneRows(person),
    el('div', { class: 'actions' }, person.active && button(person.devices.length ? 'Collega un altro telefono' : 'Collega un telefono', () => pairPhone(person)), button('Modifica', () => (pro ? proSheet(pro, person) : deskSheet(person)), { class: 'quiet' })));
}
function phoneRows(person) {
  const drop = device => confirmSheet('Scollegare il telefono?', `Il telefono di ${person.name} (${device.label}) non vedrà più l’agenda, da subito.`, 'Scollega', async () => { await db('db_device_remove', { method: 'POST', body: { id: device.id } }); toast('Telefono scollegato.'); await loadBusiness(); });
  return el('div', { class: 'rows' }, el('div', { class: 'row' }, el('strong', { text: 'Dal telefono' }), el('span'), el('small', { text: person.devices.length ? roleText(person.role) : 'Nessun telefono collegato' })),
    person.devices.map(device => el('div', { class: 'row' }, el('strong', { text: device.label }), button('Scollega', () => drop(device), { class: 'quiet' }),
      el('small', { text: device.moved ? 'Il computer ha cambiato indirizzo: collega di nuovo il telefono.' : `Aperto ${seenAt(device.lastSeen)}` }))),
    person.alerts && el('div', { class: 'row' }, el('strong', { text: 'Avvisi su WhatsApp' }), button('Spegni', async () => { await db('db_member_alerts_off', { method: 'POST', body: { id: person.memberId } }); toast('Avvisi spenti.'); await loadBusiness(); }, { class: 'quiet' }), el('small', { text: `Al numero ${person.alerts}` })));
}
/** chi risponde al telefono o sta alla cassa: vede l'agenda di tutti ma non ne ha una sua */
function deskSheet(person) {
  const name = el('input', { maxLength: 120, required: true, value: person?.name || '' });
  const role = options(el('select'), ROLES.slice(1).map(([id, label]) => ({ id, label })), 'id', 'label');
  role.value = person?.role || 'banco';
  sheetForm(person ? 'Modifica persona' : 'Chi sta al banco?', [field('Nome', name), field('Dal suo telefono', role), !person && el('p', { class: 'note', text: 'È per chi non prende appuntamenti a suo nome. Chi ne prende si aggiunge con «Aggiungi persona».' })], async () => {
    const saved = await db('db_member_save', { method: 'POST', body: { ...(person ? { id: person.memberId } : {}), name: name.value, role: role.value } });
    await afterSave('Salvato.');
    if (!person) await pairPhone({ memberId: saved.id, name: name.value.trim(), devices: [] });
  });
  if (person) $('sheet').querySelector('.actions').append(button('Togli dalla squadra', () => confirmSheet(`Togliere ${person.name}?`, 'I suoi telefoni si scollegano subito.', 'Togli', async () => { await db('db_member_remove', { method: 'POST', body: { id: person.memberId } }); await loadBusiness(); }), { class: 'quiet' }));
}

// ---- collegare un telefono: prima il wi-fi, poi il codice personale ----
function phonesClosed(phones) {
  openSheet('Prima apri synk ai telefoni', el('p', { text: phones.on ? 'Non trovo la rete dell’attività. Il computer deve essere collegato al Wi‑Fi o al cavo del router, non a internet con una chiavetta o con il telefono.' : 'Per sicurezza synk risponde solo a questo computer. I telefoni li fai entrare tu, una volta sola.' }),
    el('ol', { class: 'steps' }, ['Apri la cartella di synk e fai doppio clic su INSTALLA_SYNK.', phones.on ? 'Premi «Ricontrolla la rete».' : 'Premi «Apri ai telefoni». Windows chiede il permesso: rispondi Sì.', 'Torna qui e premi Riprova.'].map(text => el('li', { text }))),
    el('div', { class: 'actions' }, button('Riprova', async () => { APP.team = await db('db_team'); if (!APP.team.phones.ready) throw new Error('È ancora chiuso.'); closeSheet(); toast('Aperto: adesso puoi collegare i telefoni.'); }, { class: 'primary' })));
}
async function pairPhone(person, done = () => loadBusiness()) {
  const team = APP.team = await db('db_team');
  if (!team.phones.ready) { phonesClosed(team.phones); return; }
  const memberId = person.memberId || (await db('db_member_save', { method: 'POST', body: { professionalId: person.professionalId } })).id;
  const invite = await db('db_pairing_create', { method: 'POST', body: { id: memberId } });
  const { qr } = await bot('/api/qr', { method: 'POST', body: { text: invite.url } });
  const known = new Set(person.devices.map(device => device.id)), first = person.name.split(' ')[0];
  const wifi = el('div', { class: 'pair-wifi' }), code = el('div', { class: 'pair-code' });
  const showCode = () => fill(code, safeQr(qr) && el('img', { src: qr, alt: `Codice QR per il telefono di ${person.name}`, width: 260, height: 260 }), el('p', {}, 'Oppure apri ', el('strong', { text: invite.address }), ' e scrivi ', el('strong', { class: 'pair-letters', text: invite.code })),
    el('p', { class: 'note', text: `Vale ${invite.minutes} minuti e per un telefono solo.` }));
  const drawWifi = async () => {
    if (!Wifi.name) { fill(wifi, el('p', { text: `Il telefono di ${first} dev’essere sul Wi‑Fi dell’attività, non su quello dei clienti.` }), button('Fai un QR anche del Wi‑Fi', askWifi, { class: 'quiet' })); return; }
    const image = (await bot('/api/qr', { method: 'POST', body: { text: wifiText(Wifi.name, Wifi.password) } })).qr;
    fill(wifi, safeQr(image) && el('img', { src: image, alt: `Codice QR del Wi‑Fi ${Wifi.name}`, width: 150, height: 150 }), el('p', {}, 'Inquadralo per entrare in ', el('strong', { text: Wifi.name })), button('Cambia', askWifi, { class: 'quiet' }));
  };
  const askWifi = () => {
    const name = el('input', { id: 'wifiName', required: true, maxLength: 32, value: Wifi.name, autocomplete: 'off' }), password = el('input', { id: 'wifiPassword', maxLength: 63, value: Wifi.password, autocomplete: 'off' }), go = el('button', { type: 'submit', text: 'Fai il QR' });
    const form = el('form', { class: 'form' }, field('Nome del Wi‑Fi', name), field('Password', password, 'Non la salvo: sparisce quando chiudi la dashboard.'), el('div', { class: 'actions' }, go));
    form.addEventListener('submit', event => { event.preventDefault(); void act(go, async () => { Object.assign(Wifi, { name: name.value.trim(), password: password.value }); await drawWifi(); }); });
    fill(wifi, form);
    name.focus();
  };
  openSheet(`Il telefono di ${first}`, team.phones.publicNetwork && el('p', { class: 'sheet-error', text: 'Windows considera questa rete pubblica e ferma i telefoni. In Impostazioni di Windows, Rete e Internet, apri le proprietà della rete e scegli Rete privata.' }),
    el('ol', { class: 'pair' }, el('li', {}, el('h3', { text: 'Entra nel Wi‑Fi' }), wifi), el('li', {}, el('h3', { text: 'Inquadra il codice con la fotocamera' }), code)));
  showCode();
  await drawWifi();
  // si guarda ogni due secondi se il telefono e' entrato, finche' la finestra resta aperta su questo codice
  const until = Date.parse(invite.expiresAt);
  const watch = setInterval(() => void (async () => {
    if (!$('sheet').open || !code.isConnected) { clearInterval(watch); return; }
    if (Date.now() > until) { clearInterval(watch); fill(code, el('p', { text: 'Questo codice è scaduto.' }), button('Fanne un altro', () => pairPhone(person, done), { class: 'primary' })); return; }
    const now = await db('db_team').catch(() => null), fresh = now?.people.find(row => row.memberId === memberId)?.devices.find(device => !known.has(device.id));
    if (!fresh || !code.isConnected) return;
    clearInterval(watch);
    APP.team = now;
    closeSheet();
    toast(`Collegato: ${first} vede l’agenda dal telefono.`);
    await done();
  })(), 2000);
}
/** formato dei QR per il Wi-Fi: i caratteri speciali vanno preceduti da una barra */
function wifiText(name, password) {
  const safe = text => text.replace(/([\\;,:"])/g, '\\$1');
  return password ? `WIFI:T:WPA;S:${safe(name)};P:${safe(password)};;` : `WIFI:T:nopass;S:${safe(name)};;`;
}

// ---- chi ha fatto cosa ----
const MOVES = { created: 'Segnato', requested: 'Chiesto', confirmed: 'Confermato', declined: 'Rifiutato', moved: 'Spostato', changed: 'Modificato', cancelled: 'Disdetto', completed: 'Fatto', no_show: 'Non è venuto' };
const moveWho = event => (event.source === 'whatsapp' ? 'da WhatsApp' : event.source === 'google' ? 'da Google Calendar' : event.member_name ? `da ${event.member_name}, dal telefono` : 'dal computer');
function moveText(event) {
  const before = [event.previous_start_time && `era ${FORMATS.short.format(new Date(event.previous_start_time))} alle ${time(event.previous_start_time)}`, event.previous_professional_name && `era con ${event.previous_professional_name}`].filter(Boolean).join(', ');
  return `${MOVES[event.kind] || 'Cambiato'} ${moveWho(event)}${before ? `: ${before}` : ''}`;
}
const moveRow = event => el('div', { class: 'row' }, el('strong', { text: `${event.client_name || 'Cliente cancellato'}${event.start_time ? `, ${FORMATS.short.format(new Date(event.start_time))} alle ${time(event.start_time)}` : ''}` }),
  el('time', { text: seenAt(event.happened_at) }), el('small', { text: moveText(event) }));
/** in fondo alla scheda di un appuntamento. si legge solo se qualcuno la apre */
function historyOf(id) {
  const body = el('div', { class: 'rows' }), node = el('details', {}, el('summary', { text: 'Chi ha fatto cosa' }), body);
  node.addEventListener('toggle', () => { if (node.open && !body.childNodes.length) void act(null, async () => {
    const { events } = await db('db_agenda_log', { query: { appointment: id } });
    fill(body, events.map(event => el('div', { class: 'row' }, el('strong', { text: moveText(event) }), el('time', { text: seenAt(event.happened_at) }))), !events.length && empty('Segnato prima che synk tenesse il registro.'));
  }); });
  return node;
}

function proSheet(pro, person = null) {
  const id = Number(pro?.professional_id), days = String(pro?.days_off || '').split(',');
  const input = {
    name: el('input', { maxLength: 120, required: true, value: pro?.full_name || '' }),
    email: el('input', { type: 'email', maxLength: 254, required: true, value: pro?.email || '' }),
    active: el('input', { type: 'checkbox', checked: pro ? Boolean(pro.is_active) : true }), role: roleSelect(person?.role || 'operatore'),
    days: DAY_NAMES.map((name, index) => el('input', { type: 'checkbox', value: index + 1, checked: days.includes(String(index + 1)) })),
  };
  const services = APP.catalog.services.filter(service => service.is_active).map(service => {
    const link = APP.catalog.assignments.find(row => Number(row.professional_id) === id && Number(row.service_id) === Number(service.service_id));
    const box = el('input', { type: 'checkbox', checked: Boolean(link) });
    const minutes = el('input', { type: 'number', min: 5, max: 960, step: 5, value: link?.duration_min ?? service.default_duration_min, disabled: !link, 'aria-label': `Minuti per ${service.service_name}` });
    box.addEventListener('change', () => { minutes.disabled = !box.checked; });
    return { id: Number(service.service_id), box, minutes, node: el('div', { class: 'skill' }, el('label', { class: 'check' }, box, ` ${service.service_name}`), el('span', {}, minutes, ' min')) };
  });
  sheetForm(pro ? 'Modifica persona' : 'Aggiungi persona', [
    el('div', { class: 'field-row' }, field('Nome e cognome', input.name), field('Email del suo Google Calendar', input.email)),
    el('fieldset', { class: 'field' }, el('legend', { text: 'Giorni liberi' }), el('div', { class: 'choices' }, input.days.map((box, index) => el('label', { class: 'choice' }, box, el('span', { text: DAY_NAMES[index] }))))),
    el('fieldset', { class: 'field' }, el('legend', { text: 'Cosa fa, e in quanto tempo' }), services.map(service => service.node), !services.length && empty('Prima aggiungi i servizi.')),
    field('Dal suo telefono', input.role), el('label', { class: 'check' }, input.active, ' Lavora qui'),
  ], async () => {
    const saved = await db('db_professional_save', { method: 'POST', body: { ...(pro ? { id } : {}), name: input.name.value, email: input.email.value, active: input.active.checked,
      daysOff: input.days.filter(box => box.checked).map(box => Number(box.value)) } });
    await db('db_professional_services_save', { method: 'POST', body: { professionalId: Number(saved.id),
      services: services.filter(service => service.box.checked).map(service => ({ serviceId: service.id, durationMin: Number(service.minutes.value) })) } });
    if (input.role.value !== (person?.role || 'operatore')) await db('db_member_save', { method: 'POST', body: { professionalId: Number(saved.id), role: input.role.value } });
    await afterSave(pro ? 'Scheda salvata.' : 'Fatto. Ricordati di condividere il suo Google Calendar con synk.');
  });
}
