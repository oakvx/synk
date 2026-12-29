'use strict';
/* attivita': servizi, squadra, orari. il bot rilegge tutto da solo entro un minuto e mezzo */

const BUSINESS_TABS = { servizi: servicesTab, squadra: teamTab, orari: hoursTab };

async function loadBusiness({ quiet = false } = {}) {
  if (quiet) return; // qui si scrive nei moduli: niente aggiornamenti sotto le mani
  const wanted = location.hash.split('/')[1];
  const tab = BUSINESS_TABS[wanted] ? wanted : 'servizi';
  for (const node of document.querySelectorAll('[data-tab]')) node.setAttribute('aria-selected', String(node.dataset.tab === tab));
  await catalog(true);
  fill($('businessBody'), await BUSINESS_TABS[tab]());
}
const afterSave = async message => { closeSheet(); toast(message); await loadBusiness(); };

function servicesTab() {
  const rows = APP.catalog.services;
  return el('div', { class: 'stack' },
    el('div', { class: 'actions' }, button('Nuovo servizio', () => serviceSheet(null), { class: 'primary' })),
    rows.length ? el('table', {}, el('thead', {}, el('tr', {}, ['Servizio', 'Durata', 'Prezzo', 'Chi lo fa', ''].map(text => el('th', { text })))),
      el('tbody', {}, rows.map(service => {
        const team = APP.catalog.professionals.filter(pro => pro.is_active && APP.catalog.assignments.some(link => Number(link.service_id) === Number(service.service_id) && Number(link.professional_id) === Number(pro.professional_id)));
        return el('tr', { class: service.is_active ? '' : 'is-off' },
          el('td', {}, el('strong', { text: service.service_name }), !service.is_active && el('small', { text: ' non prenotabile' })),
          el('td', { text: `${duration(Number(service.default_duration_min))}${Number(service.buffer_after_min) ? ` + ${service.buffer_after_min} di pausa` : ''}` }),
          el('td', { text: euro(service.base_price) || 'su richiesta' }),
          el('td', {}, team.length ? el('span', { text: team.map(pro => pro.full_name.split(' ')[0]).join(', ') }) : el('small', { class: 'is-bad', text: 'nessuno: abilitalo in Squadra' })),
          el('td', {}, button('Modifica', () => serviceSheet(service), { class: 'quiet' })));
      }))) : empty('Aggiungi il primo servizio: nome, durata e prezzo.'));
}
function serviceSheet(service) {
  const input = {
    name: el('input', { maxLength: 120, required: true, value: service?.service_name || '' }),
    minutes: el('input', { type: 'number', min: 5, max: 960, step: 5, required: true, value: service?.default_duration_min ?? 30 }),
    pause: el('input', { type: 'number', min: 0, max: 180, step: 5, required: true, value: service?.buffer_after_min ?? 0 }),
    price: el('input', { type: 'number', min: 0, max: 9999999, step: 0.5, value: service?.base_price ?? '' }),
    synonyms: el('textarea', { rows: 2, maxLength: 1000, value: service?.synonyms || '', placeholder: 'gomme, cambio gomme, pneumatici' }),
    active: el('input', { type: 'checkbox', checked: service ? Boolean(service.is_active) : true }),
  };
  sheetForm(service ? 'Modifica servizio' : 'Nuovo servizio', [
    field('Nome', input.name),
    el('div', { class: 'field-row' }, field('Durata, minuti', input.minutes), field('Pausa dopo, minuti', input.pause), field('Prezzo, €', input.price)),
    field('Come lo chiamano i clienti', input.synonyms, 'Separa con la virgola. Serve al bot per capire “devo cambiare le gomme”.'),
    el('label', { class: 'check' }, input.active, ' Si può prenotare'),
  ], async () => {
    await db('db_service_save', { method: 'POST', body: { ...(service ? { id: Number(service.service_id) } : {}), name: input.name.value, durationMin: Number(input.minutes.value),
      bufferAfterMin: Number(input.pause.value), price: input.price.value, synonyms: input.synonyms.value, active: input.active.checked } });
    await afterSave('Servizio salvato. Il bot lo usa entro un minuto e mezzo.');
  });
}
function sheetForm(title, fields, work) {
  const save = el('button', { type: 'submit', class: 'primary', text: 'Salva' });
  const form = el('form', { class: 'form' }, fields, el('div', { class: 'actions' }, save));
  form.addEventListener('submit', event => { event.preventDefault(); void act(save, work); });
  openSheet(title, form);
}

function teamTab() {
  const pros = APP.catalog.professionals;
  return el('div', { class: 'stack' },
    el('div', { class: 'actions' }, button('Aggiungi persona', () => proSheet(null), { class: 'primary' })),
    pros.length ? el('div', { class: 'people' }, pros.map(pro => {
      const services = APP.catalog.assignments.filter(link => Number(link.professional_id) === Number(pro.professional_id))
        .map(link => APP.catalog.services.find(service => Number(service.service_id) === Number(link.service_id))?.service_name).filter(Boolean);
      const off = String(pro.days_off || '').split(',').filter(Boolean).map(day => DAY_NAMES[day - 1]);
      return el('article', { class: `paper person${pro.is_active ? '' : ' is-off'}` }, el('h2', { text: pro.full_name }),
        el('p', { text: services.length ? services.join(', ') : 'Nessun servizio abilitato: non può ricevere prenotazioni.' }),
        el('p', { class: 'note', text: [pro.is_active ? '' : 'Non lavora più qui.', off.length ? `Non c’è: ${off.join(', ')}.` : '', pro.email || 'Manca l’email del calendario.'].filter(Boolean).join(' ') }),
        el('div', { class: 'actions' }, button('Modifica', () => proSheet(pro), { class: 'quiet' })));
    })) : empty('Aggiungi chi lavora con te.'));
}
function proSheet(pro) {
  const id = Number(pro?.professional_id), days = String(pro?.days_off || '').split(',');
  const input = {
    name: el('input', { maxLength: 120, required: true, value: pro?.full_name || '' }),
    email: el('input', { type: 'email', maxLength: 254, required: true, value: pro?.email || '' }),
    active: el('input', { type: 'checkbox', checked: pro ? Boolean(pro.is_active) : true }),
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
    el('label', { class: 'check' }, input.active, ' Lavora qui'),
  ], async () => {
    const saved = await db('db_professional_save', { method: 'POST', body: { ...(pro ? { id } : {}), name: input.name.value, email: input.email.value, active: input.active.checked,
      daysOff: input.days.filter(box => box.checked).map(box => Number(box.value)) } });
    await db('db_professional_services_save', { method: 'POST', body: { professionalId: Number(saved.id),
      services: services.filter(service => service.box.checked).map(service => ({ serviceId: service.id, durationMin: Number(service.minutes.value) })) } });
    await afterSave(pro ? 'Scheda salvata.' : 'Fatto. Ricordati di condividere il suo Google Calendar con synk.');
  });
}

async function hoursTab() {
  const [plan, team] = await Promise.all([bot('/api/schedule'), bot('/api/absences')]);
  const rows = plan.hours.map((day, index) => {
    const open = el('input', { type: 'checkbox', checked: !day.closed, 'aria-label': `${DAY_NAMES[index]} aperto` });
    const [from, to, pauseFrom, pauseTo] = [['open', 'apertura'], ['close', 'chiusura'], ['breakStart', 'inizio pausa'], ['breakEnd', 'fine pausa']]
      .map(([key, label]) => el('input', { type: 'time', value: day[key] || '', disabled: day.closed, 'aria-label': `${DAY_NAMES[index]}, ${label}` }));
    open.addEventListener('change', () => { for (const input of [from, to, pauseFrom, pauseTo]) input.disabled = !open.checked; });
    return { weekday: day.weekday, open, from, to, pauseFrom, pauseTo,
      node: el('tr', {}, el('td', {}, el('label', { class: 'check' }, open, ` ${capital(DAY_NAMES[index])}`)), el('td', {}, from, ' – ', to), el('td', {}, pauseFrom, ' – ', pauseTo)) };
  });
  const closed = new Set(plan.closedDates.filter(day => day >= isoDay())), past = plan.closedDates.filter(day => day < isoDay());
  const list = el('div', { class: 'choices' });
  const newDate = el('input', { type: 'date', min: isoDay(), 'aria-label': 'Data di chiusura' });
  const renderClosed = () => fill(list, ...[...closed].sort().map(day => el('span', { class: 'chip' }, FORMATS.short.format(noon(day)) + (day.slice(0, 4) === isoDay().slice(0, 4) ? '' : ` ${day.slice(0, 4)}`),
    button('Togli', () => { closed.delete(day); renderClosed(); }, { class: 'quiet', 'aria-label': `Riapri ${longDay(day)}` }))));
  renderClosed();
  const save = el('button', { type: 'submit', class: 'primary', text: 'Salva orari e chiusure' });
  const form = el('form', { class: 'paper form' }, el('h2', { text: 'Settimana' }),
    el('table', {}, el('thead', {}, el('tr', {}, ['Giorno', 'Orario', 'Pausa'].map(text => el('th', { text })))), el('tbody', {}, rows.map(row => row.node))),
    el('h2', { text: 'Date di chiusura' }), el('p', { class: 'note', text: 'Le feste nazionali ci sono già. Se un giorno di festa lavori, toglilo.' }), list,
    el('div', { class: 'field-row' }, newDate, button('Aggiungi data', () => { if (newDate.value) { closed.add(newDate.value); newDate.value = ''; renderClosed(); } })),
    el('div', { class: 'actions' }, save));
  form.addEventListener('submit', event => {
    event.preventDefault();
    void act(save, async () => {
      await bot('/api/schedule', { method: 'PUT', body: { closedDates: [...past, ...closed].sort(), hours: rows.map(row => ({ weekday: row.weekday, closed: !row.open.checked, open: row.from.value, close: row.to.value,
        breakStart: row.open.checked ? row.pauseFrom.value : '', breakEnd: row.open.checked ? row.pauseTo.value : '' })) } });
      toast('Orari salvati. Gli appuntamenti già presi non si spostano: controlla l’agenda.');
    });
  });

  const pro = options(el('select', { required: true }), team.professionals, 'professional_id', 'full_name', 'Chi');
  const start = el('input', { type: 'date', required: true, min: isoDay() }), end = el('input', { type: 'date', required: true, min: isoDay() });
  start.addEventListener('change', () => { end.min = start.value; if (!end.value || end.value < start.value) end.value = start.value; });
  const add = el('button', { type: 'submit', class: 'primary', text: 'Segna assenza' });
  const absence = el('form', { class: 'paper form' }, el('h2', { text: 'Ferie e assenze' }),
    el('div', { class: 'rows' }, team.absences.filter(row => row.end_day >= isoDay()).map(row => el('div', { class: 'row' }, el('strong', { text: row.full_name }), el('span'),
      el('small', { text: row.start_day === row.end_day ? longDay(row.start_day) : `Dal ${FORMATS.short.format(noon(row.start_day))} al ${FORMATS.short.format(noon(row.end_day))}` }),
      button('Togli', async () => { await bot('/api/absences/delete', { method: 'POST', body: { id: Number(row.absence_id) } }); await loadBusiness(); }, { class: 'quiet' })))),
    el('div', { class: 'field-row' }, field('Chi', pro), field('Dal', start), field('Al', end)), el('div', { class: 'actions' }, add));
  absence.addEventListener('submit', event => {
    event.preventDefault();
    void act(add, async () => {
      await bot('/api/absences', { method: 'POST', body: { professionalId: Number(pro.value), startDay: start.value, endDay: end.value } });
      toast('Assenza segnata. Se in quei giorni ha appuntamenti, spostali dall’agenda.');
      await loadBusiness();
    });
  });
  return el('div', { class: 'hours' }, form, absence);
}

PAGES.attivita = { load: loadBusiness };
document.addEventListener('DOMContentLoaded', () => {
  for (const node of document.querySelectorAll('[data-tab]')) node.addEventListener('click', () => void goTo(`attivita/${node.dataset.tab}`));
});
