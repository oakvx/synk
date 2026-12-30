'use strict';
/* agenda: il giorno in colonne (una per persona) e la settimana in elenco. a sinistra lo spillone dei lavori finiti */

const Agenda = { day: isoDay(), view: 'day', rows: [], todayRows: [], fresh: new Set(), landing: new Set(), plan: null, absences: [], maintenance: false, sequence: 0, done: null };
const OPEN = new Set(['confirmed', 'pending']);
const ACTIVE = new Set([...OPEN, 'completed', 'no_show']);
const STATUS_LABEL = { pending: 'Aspetta un tuo sì', completed: 'Fatto', no_show: 'Non è venuto', cancelled: 'Disdetto', canceled: 'Disdetto', annullato: 'Disdetto' };
const DAY_NAMES = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];

const active = row => ACTIVE.has(row.status);
const minutesLong = row => Math.round((new Date(row.end_time) - new Date(row.start_time)) / 60000);
/** un lavoro e' finito quando e' passata la sua ora: "Fatto" serve a chiuderlo prima e liberare il posto */
const isOver = row => row.status === 'completed' || new Date(row.end_time) <= new Date();
const isDone = row => isOver(row) && row.status !== 'no_show' && row.status !== 'pending';

/** apertura di un giorno: null se chiuso, altrimenti { from, to, breaks } in minuti */
function openingOf(iso) {
  const hours = Agenda.plan?.hours.find(row => row.weekday === weekdayOf(iso));
  if (!hours || hours.closed || Agenda.plan.closedDates.includes(iso)) return null;
  const breaks = hours.breakStart && hours.breakEnd ? [[toMinutes(hours.breakStart), toMinutes(hours.breakEnd)]] : [];
  return { from: toMinutes(hours.open), to: toMinutes(hours.close), breaks };
}
function whyAway(pro, iso) {
  const absence = Agenda.absences.find(row => Number(row.professional_id) === Number(pro.professional_id) && row.start_day <= iso && row.end_day >= iso);
  if (absence) return 'Assente';
  return String(pro.days_off || '').split(',').includes(String(weekdayOf(iso))) ? 'Giorno libero' : null;
}
/** in colonna chi lavora qui, piu' chi non ci lavora piu' ma quel giorno ha ancora appuntamenti */
const columnsFor = rows => APP.catalog.professionals.filter(pro => pro.is_active || rows.some(row => Number(row.professional_id) === Number(pro.professional_id)));
const rowsOn = iso => Agenda.rows.filter(row => active(row) && isoDay(row.start_time) === iso);
const fetchDays = (from, to) => db('db_appointments', { query: { mode: 'all', from, to, limit: 1000 } });

async function loadAgenda({ quiet = false } = {}) {
  const sequence = ++Agenda.sequence;
  const monday = mondayOf(Agenda.day);
  if (!quiet && !Agenda.plan) fill($('agendaBody'), empty('Apro l’agenda…'));
  const [data, plan, team] = await Promise.all([
    fetchDays(monday, addDays(monday, 6)),
    bot('/api/schedule').catch(() => Agenda.plan || { hours: [], closedDates: [], unknown: true }),
    bot('/api/absences').catch(() => ({ absences: Agenda.absences })),
    catalog(true),
  ]).catch(error => {
    // meglio niente agenda che un'agenda vecchia
    Agenda.rows = [];
    fill($('agendaBody'), empty('Agenda non disponibile. Non mostro dati vecchi: riprova fra poco.'));
    throw error;
  });
  if (sequence !== Agenda.sequence) return;
  Object.assign(Agenda, { rows: data.appointments, maintenance: data.maintenance, plan, absences: team.absences });
  renderAgenda();
  if (mondayOf(isoDay()) === monday) updateNext(rowsOn(isoDay())); else await refreshNext();
  // finche' google calendar non ha confermato si ricontrolla spesso
  clearTimeout(Agenda.follow);
  if (Agenda.rows.some(row => row.calendar_status === 'pending')) {
    Agenda.follow = setTimeout(() => { if (APP.page === 'agenda' && !$('sheet').open) void loadAgenda({ quiet: true }).catch(() => {}); }, 6000);
  }
}
/** il prossimo di oggi, per l'isola */
function updateNext(rows) {
  Agenda.todayRows = rows;
  islandNext({ next: rows.filter(row => OPEN.has(row.status) && new Date(row.start_time) > new Date()).sort((a, b) => new Date(a.start_time) - new Date(b.start_time))[0] || null });
}
const refreshNext = async () => updateNext((await fetchDays(isoDay(), isoDay())).appointments.filter(active));
/** l'agenda e' cambiata altrove: si ridisegna se e' aperta, altrimenti basta il prossimo appuntamento */
const refreshToday = () => (APP.page === 'agenda' && !$('sheet').open ? loadAgenda({ quiet: true }) : refreshNext());
async function appointmentById(id, iso) {
  const row = (await fetchDays(iso, iso)).appointments.find(item => Number(item.appointment_id) === Number(id));
  if (!row) throw Object.assign(new Error(), { code: 'appointment_changed_reload' });
  return row;
}

function renderAgenda() {
  const today = isoDay(), date = longDay(Agenda.day);
  const cut = date.indexOf(' ');
  fill($('agendaTitle'), ...(Agenda.view === 'day' ? [date.slice(0, cut), date.slice(cut + 1)] : weekTitle()).flatMap(text => [el('span', { text }), ' ']));
  $('goDate').value = Agenda.day;
  $('goToday').hidden = Agenda.day === today;
  for (const node of document.querySelectorAll('[data-view]')) node.setAttribute('aria-pressed', String(node.dataset.view === Agenda.view));
  renderWeekStrip(today);
  renderCount(today);
  const scroll = $('agendaBody').firstElementChild?.scrollLeft || 0;
  fill($('agendaBody'), Agenda.view === 'day' ? dayView(Agenda.day, today) : weekView(today));
  if (scroll) $('agendaBody').firstElementChild.scrollLeft = scroll;
}
function weekTitle() {
  const from = mondayOf(Agenda.day), to = addDays(from, 6);
  const month = iso => fmt({ month: 'long' }).format(noon(iso));
  const day = iso => Number(iso.slice(8));
  return month(from) === month(to) ? ['Settimana', `${day(from)}–${day(to)} ${month(to)}`] : [`${day(from)} ${month(from)} –`, `${day(to)} ${month(to)}`];
}
/** "4 fatti, 9 da fare" e lo spillone, che riceve un foglietto quando il numero sale */
function renderCount(today) {
  const rows = Agenda.view === 'day' ? rowsOn(Agenda.day) : Agenda.rows.filter(active);
  const done = rows.filter(isDone).length, left = rows.filter(row => OPEN.has(row.status) && !isOver(row)).length, ask = rows.filter(row => row.status === 'pending').length;
  const strong = text => el('strong', { text });
  const say = Agenda.view === 'day' && Agenda.day > today ? (left ? [strong(left === 1 ? '1 appuntamento' : `${left} appuntamenti`)] : ['Ancora nessuno']) :
    !rows.length ? ['Nessun appuntamento'] : [strong(done === 1 ? '1 fatto' : `${done} fatti`), left ? `, ${left} da fare` : ''];
  fill($('agendaCount'), say, ask > 0 && el('span', { text: ask === 1 ? 'Uno giallo aspetta un tuo sì' : `${ask} gialli aspettano un tuo sì` }));
  const key = `${Agenda.view} ${Agenda.day}`;
  drawSpike(done, { dropping: Agenda.done?.key === key && done > Agenda.done.count });
  Agenda.done = { key, count: done };
}

/** la riga sotto ogni giorno e' lunga quanto il tempo gia' preso */
function renderWeekStrip(today) {
  const monday = mondayOf(Agenda.day);
  fill($('weekDays'), ...DAY_NAMES.map((name, index) => {
    const iso = addDays(monday, index), rows = rowsOn(iso), opening = openingOf(iso);
    const working = columnsFor(rows).filter(pro => !whyAway(pro, iso)).length || 1;
    const minutes = opening ? (opening.to - opening.from - opening.breaks.reduce((sum, [a, b]) => sum + b - a, 0)) * working : 0;
    const booked = rows.reduce((sum, row) => sum + minutesLong(row), 0);
    const count = rows.length === 1 ? '1 appuntamento' : `${rows.length} appuntamenti`;
    return el('button', {
      type: 'button', class: `week-day${iso === today ? ' is-today' : ''}${opening ? '' : ' is-closed'}`,
      'aria-pressed': String(iso === Agenda.day && Agenda.view === 'day'), 'aria-label': `${longDay(iso)}, ${opening ? count : 'chiuso'}`,
      on: { click: () => { Agenda.view = 'day'; Agenda.day = iso; renderAgenda(); } },
    }, el('span', { class: 'week-name', text: name.slice(0, 3) }), el('strong', { text: Number(iso.slice(8)) }),
    opening && el('span', { class: 'load' }, el('i', { style: { width: `${Math.min(100, booked / minutes * 100)}%` } })));
  }));
}

function dayView(iso, today) {
  const rows = rowsOn(iso), pros = columnsFor(rows), opening = openingOf(iso);
  if (!pros.length) {
    return el('div', { class: 'blank' }, el('h2', { text: 'Manca la squadra' }), el('p', { text: 'Aggiungi chi lavora con te e quali servizi fa: l’agenda si riempie da lì.' }),
      button('Vai alla squadra', () => goTo('attivita/squadra'), { class: 'primary' }));
  }
  if (!opening && !rows.length) return el('div', { class: 'blank' }, el('h2', { text: 'Siete chiusi' }), el('p', { text: closedReason(iso) }));

  const starts = rows.map(row => minutesOf(row.start_time)), ends = rows.map(row => minutesOf(row.start_time) + minutesLong(row));
  const from = Math.floor(Math.min(opening?.from ?? 24 * 60, ...starts) / 60) * 60;
  const to = Math.ceil(Math.max(opening?.to ?? 0, ...ends) / 60) * 60;
  const place = (minutes, long) => ({ '--at': (minutes - from) / 60, ...(long === undefined ? {} : { '--long': long / 60 }) });
  const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
  const now = minutesOf(new Date()), showNow = iso === today && now > from && now < to;
  const shut = opening ? [[from, opening.from], ...opening.breaks, [opening.to, to]].filter(([a, b]) => b > a) : [[from, to]];

  const column = pro => {
    const away = whyAway(pro, iso);
    const cell = el('div', { class: `day-column${away ? ' is-away' : ''}` });
    if (away) cell.append(el('p', { class: 'away-note', text: away }));
    else for (const [a, b] of shut) cell.append(el('div', { class: 'shut', style: place(a, b - a) }));
    // un tocco sul vuoto apre il modulo gia' compilato, al quarto d'ora piu' vicino
    if (!away && opening && iso >= today) cell.addEventListener('click', event => {
      if (event.target.closest('.slip')) return;
      const box = cell.getBoundingClientRect();
      const minutes = from + Math.floor((event.clientY - box.top) / box.height * (to - from) / 15) * 15;
      if (shut.some(([a, b]) => minutes >= a && minutes < b)) return;
      void act(null, () => openBooking(null, { professionalId: pro.professional_id, day: iso, time: clock(minutes) }));
    });
    if (showNow) cell.append(el('div', { class: 'now', style: place(now) }));
    cell.append(...rows.filter(row => Number(row.professional_id) === Number(pro.professional_id)).map(row => slip(row, place(minutesOf(row.start_time), minutesLong(row)))));
    return cell;
  };
  return el('div', { class: `day${iso < today ? ' is-past' : ''}`, style: { '--columns': pros.length, '--hours': (to - from) / 60 } },
    el('div', { class: 'day-heads' }, el('span', { class: 'corner' }), pros.map(pro => el('h2', { text: pro.full_name }))),
    el('div', { class: 'day-grid' },
      el('div', { class: 'day-hours' }, hours.filter(minutes => !showNow || Math.abs(minutes - now) > 9).map(minutes => el('span', { style: place(minutes), text: clock(minutes) })),
        showNow && el('span', { class: 'now-time', style: place(now), text: clock(now) })),
      pros.map(column)));
}
function closedReason(iso) {
  if (Agenda.plan?.unknown) return 'Non riesco a leggere gli orari.';
  return Agenda.plan?.closedDates.includes(iso) ? 'È fra le date di chiusura. Le trovi in Attività, Orari e chiusure.' : `Il ${DAY_NAMES[weekdayOf(iso) - 1]} è giorno di chiusura.`;
}

function slipState(row) {
  if (row.status === 'no_show') return ' is-over is-missed';
  if (row.status === 'pending') return ' is-ask';
  if (isOver(row)) return ' is-over';
  if (['attention', 'unbound'].includes(row.calendar_status)) return ' is-alert';
  return Agenda.fresh.has(Number(row.appointment_id)) ? ' is-new' : '';
}
function slip(row, style, ...more) {
  const alert = slipState(row) === ' is-alert' ? 'Google non aggiornato' : '';
  const node = el('button', {
    type: 'button', class: `slip${minutesLong(row) < 45 && !more.length ? ' is-short' : ''}${slipState(row)}${Agenda.landing.has(Number(row.appointment_id)) ? ' is-landing' : ''}`, style, 'data-id': row.appointment_id,
    'aria-label': [time(row.start_time), row.client_name, row.service_names, STATUS_LABEL[row.status], alert].filter(Boolean).join(', '),
  }, el('strong', { text: row.client_name }), el('span', { text: `${time(row.start_time)} ${row.service_names}` }), ...more, alert && el('span', { text: alert }));
  node.addEventListener('click', () => { Agenda.fresh.delete(Number(row.appointment_id)); node.classList.remove('is-new'); openAppointment(row); });
  return node;
}

function weekView(today) {
  const monday = mondayOf(Agenda.day);
  return el('div', { class: 'week' }, DAY_NAMES.map((name, index) => {
    const iso = addDays(monday, index), rows = rowsOn(iso), opening = openingOf(iso);
    return el('section', { class: `week-column${iso === today ? ' is-today' : ''}` },
      el('h2', { text: `${capital(name)} ${Number(iso.slice(8))}` }),
      rows.map(row => slip(row, undefined, el('small', { text: `con ${(row.professional_name || 'nessuno').split(' ')[0]}` }))),
      !rows.length && el('p', { class: 'empty', text: opening ? 'Libero' : 'Chiuso' }));
  }));
}

// ---- un appuntamento, e quello che si puo' fare adesso ----
async function setStatus(row, status) {
  try { await db('db_appointment_cancel', { method: 'POST', body: { id: Number(row.appointment_id), updatedAt: row.updated_at, status } }); }
  catch (error) { if (error.code === 'appointment_changed_reload') { closeSheet(); await loadAgenda({ quiet: true }); } throw error; }
}
/** scrive al cliente. l'appuntamento e' gia' salvato: se WhatsApp non va, si dice solo che l'avviso manca */
async function notifyClient(row, kind, saved) {
  try {
    await bot('/api/appointments/notify', { method: 'POST', body: { id: Number(row.appointment_id), kind } });
    toast(`${saved} ${row.client_name.split(' ')[0]} riceve un messaggio.`);
  } catch (error) { toast(`${saved} Il messaggio però non è partito. ${errorText(error)}`, true); }
}
/** risposta a una richiesta gialla: prima l'agenda, poi il messaggio */
async function answerRequest(row, accept) {
  await setStatus(row, accept ? 'confirmed' : 'cancelled');
  closeSheet();
  await notifyClient(row, accept ? 'accepted' : 'declined', accept ? 'Confermato.' : 'Tolto dall’agenda.');
  await refreshToday();
}
async function finishAppointment(row) {
  const place = document.querySelector(`.slip[data-id="${Number(row.appointment_id)}"]`)?.getBoundingClientRect();
  await setStatus(row, 'completed');
  closeSheet();
  if (place) await flySlip(row.client_name, place, $('spike').getBoundingClientRect(), { color: '#fff', landing: false });
  await loadAgenda({ quiet: true });
}

function openAppointment(row) {
  const started = new Date(row.start_time) <= new Date(), open = OPEN.has(row.status), ask = row.status === 'pending';
  const locked = row.calendar_status !== 'synced' || Agenda.maintenance;
  const facts = [
    ['Quando', `${longDay(isoDay(row.start_time))}, ${time(row.start_time)}–${time(row.end_time)} (${duration(minutesLong(row))})`],
    ['Servizio', row.service_names], ['Con', row.professional_name], ['Prezzo', euro(row.price)], ['Telefono', phoneLabel(row.client_phone)],
    ['Stato', STATUS_LABEL[row.status] || null],
  ].filter(([, value]) => value);
  const cancel = tell => async () => {
    await setStatus(row, 'cancelled');
    closeSheet();
    if (tell) await notifyClient(row, 'cancelled', 'Disdetto.'); else toast('Disdetto. Lo tolgo anche da Google Calendar.');
    await loadAgenda({ quiet: true });
  };
  const askCancel = () => openSheet('Disdire l’appuntamento?', el('p', { text: `${row.client_name}, ${longDay(isoDay(row.start_time)).toLowerCase()} alle ${time(row.start_time)}. Sparisce anche da Google Calendar.` }),
    el('div', { class: 'actions' }, row.client_phone && button('Disdici e avvisa', cancel(true), { class: 'danger' }), button(row.client_phone ? 'Disdici senza avvisare' : 'Disdici', cancel(false), row.client_phone ? {} : { class: 'danger' }), button('Lascia così', closeSheet, { class: 'quiet' })));
  const actions = [];
  if (ask && !started) actions.push(button('Va bene', () => answerRequest(row, true), { class: 'primary', disabled: locked }), button('Non posso', () => answerRequest(row, false), { disabled: locked }));
  if (open && !ask && started) actions.push(button('Fatto', () => finishAppointment(row), { class: 'primary', disabled: locked }));
  if (open && started) actions.push(button('Non è venuto', async () => { await setStatus(row, 'no_show'); closeSheet(); toast('Segnato: non è venuto.'); await loadAgenda({ quiet: true }); }, { disabled: locked }));
  if (open && !started) actions.push(button('Sposta o modifica', () => openBooking(row), { class: ask ? '' : 'primary', disabled: locked }));
  if (row.client_phone) actions.push(button('Scrivi', () => { closeSheet(); return goTo(`messaggi/${row.client_phone}`); }));
  if (open && !started && !ask) actions.push(button('Disdici', askCancel, { disabled: locked }));
  const note = row.calendar_status === 'pending' ? 'Sto aggiornando Google Calendar: fra qualche secondo potrai modificarlo.' :
    row.calendar_status === 'attention' ? 'Google Calendar non ha accettato l’ultima modifica. Guarda in Impostazioni, Da controllare.' :
      row.calendar_status === 'unbound' ? 'Non è collegato a Google Calendar: per cambiarlo chiama l’assistenza.' : null;
  openSheet(row.client_name,
    el('dl', { class: 'facts' }, facts.map(([label, value]) => [el('dt', { text: label }), el('dd', { text: value })])),
    note && el('p', { class: 'note', text: note }), el('div', { class: 'actions' }, actions), historyOf(Number(row.appointment_id)));
}

PAGES.agenda = { load: loadAgenda, refreshEvery: 60000 };
document.addEventListener('DOMContentLoaded', () => {
  const move = day => { Agenda.day = day; return act(null, () => loadAgenda()); };
  $('weekBack').addEventListener('click', () => void move(addDays(Agenda.day, -7)));
  $('weekForward').addEventListener('click', () => void move(addDays(Agenda.day, 7)));
  $('goToday').addEventListener('click', () => void move(isoDay()));
  $('goDate').addEventListener('change', event => { if (event.target.value) void move(event.target.value); });
  for (const node of document.querySelectorAll('[data-view]')) node.addEventListener('click', () => { Agenda.view = node.dataset.view; renderAgenda(); });
  $('newAppointment').addEventListener('click', event => void act(event.currentTarget, () => openBooking(null, { day: Agenda.day < isoDay() ? isoDay() : Agenda.day })));
});
