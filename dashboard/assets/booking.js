'use strict';
/* modulo appuntamento: cliente, servizi, persona, giorno e ora. l'ultima parola e' del server */

const Booking = { editing: null, client: null, services: [] };

/** minuti in agenda per quella persona, pausa dopo compresa. 0 se non fa quel servizio */
function minutesFor(professionalId, serviceId) {
  const link = APP.catalog.assignments.find(row => Number(row.professional_id) === Number(professionalId) && Number(row.service_id) === Number(serviceId));
  const service = APP.catalog.services.find(row => Number(row.service_id) === Number(serviceId));
  return link && service ? Number(link.duration_min) + Number(service.buffer_after_min) : 0;
}

async function openBooking(row, preset = {}) {
  await catalog(true);
  const pros = APP.catalog.professionals.filter(pro => pro.is_active);
  Object.assign(Booking, {
    editing: row, services: (row?.service_ids || []).map(Number),
    client: row ? { client_id: row.client_id, full_name: row.client_name, phone: row.client_phone } : preset.client || null,
  });
  const professional = options(el('select', { id: 'bookingPro', required: true }), pros, 'professional_id', 'full_name', pros.length > 1 ? 'Scegli' : undefined);
  const chosen = row?.professional_id ?? preset.professionalId;
  if (chosen && pros.some(pro => Number(pro.professional_id) === Number(chosen))) professional.value = String(chosen);
  const day = el('input', { id: 'bookingDay', type: 'date', required: true, value: row ? isoDay(row.start_time) : preset.day || isoDay() });
  const start = el('input', { id: 'bookingTime', type: 'time', required: true, step: 300, value: row ? time(row.start_time) : preset.time || '' });
  const save = el('button', { id: 'bookingSave', type: 'submit', class: 'primary', text: row ? 'Salva modifiche' : 'Segna' });
  const form = el('form', { id: 'bookingForm', class: 'form' },
    el('div', { id: 'bookingClient' }),
    el('fieldset', { class: 'field' }, el('legend', { text: 'Servizi' }), el('div', { id: 'bookingServices', class: 'choices' })),
    el('div', { class: 'field-row' }, field('Con chi', professional), field('Giorno', day), field('Ora', start)),
    el('p', { id: 'bookingTotal', class: 'note', 'aria-live': 'polite' }),
    el('div', { class: 'actions' }, save));
  professional.addEventListener('change', renderBooking);
  start.addEventListener('input', renderTotal);
  form.addEventListener('submit', event => { event.preventDefault(); void act(save, () => saveBooking()); });
  openSheet(row ? 'Sposta o modifica' : 'Chi viene?', form);
  renderClientPicker();
  renderBooking();
  $('bookingSearch')?.focus({ preventScroll: true });
}

function renderBooking() { renderServices(); renderTotal(); }

function renderServices() {
  const professionalId = $('bookingPro').value;
  // chi si sceglie limita i servizi; senza nessuna scelta si vedono tutti
  const rows = APP.catalog.services.filter(service => service.is_active && (!professionalId || minutesFor(professionalId, service.service_id)));
  Booking.services = Booking.services.filter(id => rows.some(service => Number(service.service_id) === id));
  fill($('bookingServices'), ...rows.map(service => {
    const id = Number(service.service_id);
    const box = el('input', { type: 'checkbox', value: id, checked: Booking.services.includes(id) });
    box.addEventListener('change', () => {
      if (box.checked && Booking.services.length >= 6) { box.checked = false; toast('Al massimo 6 servizi per appuntamento.', true); return; }
      Booking.services = box.checked ? [...Booking.services, id] : Booking.services.filter(other => other !== id);
      renderPros();
      renderTotal();
    });
    return el('label', { class: 'choice' }, box, el('span', { text: service.service_name }));
  }), ...(rows.length ? [] : [empty('Nessun servizio abilitato per questa persona. Si abilitano in Attività, Squadra.')]));
  renderPros();
}
/** spegne chi non fa tutti i servizi scelti */
function renderPros() {
  for (const option of $('bookingPro').options) {
    if (option.value) option.disabled = Booking.services.some(id => !minutesFor(option.value, id));
  }
}
function renderTotal() {
  const professionalId = $('bookingPro').value;
  const minutes = professionalId ? Booking.services.reduce((sum, id) => sum + minutesFor(professionalId, id), 0) : 0;
  const price = Booking.services.reduce((sum, id) => sum + Number(APP.catalog.services.find(service => Number(service.service_id) === id)?.base_price || 0), 0);
  const start = $('bookingTime').value;
  $('bookingTotal').textContent = !minutes ? '' : [`Dura ${duration(minutes)}`, start && `finisce alle ${clock(toMinutes(start) + minutes)}`, price && euro(price)].filter(Boolean).join(', ');
}

/** cliente: cerca per nome o telefono, oppure creala qui */
function renderClientPicker() {
  const box = $('bookingClient');
  if (Booking.client) {
    fill(box, el('p', { class: 'chosen' }, el('strong', { text: Booking.client.full_name }), ` ${phoneLabel(Booking.client.phone)} `,
      button('Cambia', () => { Booking.client = null; renderClientPicker(); $('bookingSearch').focus(); }, { class: 'quiet' })));
    return;
  }
  const search = el('input', { id: 'bookingSearch', type: 'search', maxLength: 80, autocomplete: 'off', placeholder: 'Nome o telefono' });
  const results = el('div', { class: 'rows picker', id: 'bookingResults' });
  let sequence = 0, timer;
  const look = async () => {
    const mine = ++sequence, text = search.value.trim();
    const { clients } = await db('db_clients', { query: { q: text } });
    if (mine !== sequence) return;
    fill(results, 
      ...clients.slice(0, 6).map(client => button('', () => { Booking.client = client; renderClientPicker(); }, { class: 'row', 'aria-label': client.full_name })),
      button(text && !/^[+\d\s]+$/.test(text) ? `Nuovo cliente: ${text}` : 'Nuovo cliente', () => renderNewClient(text), { class: 'row row-new' }));
    clients.slice(0, 6).forEach((client, index) => results.children[index].append(el('strong', { text: client.full_name }), el('small', { text: phoneLabel(client.phone) })));
  };
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => void act(null, look), 180); });
  fill(box, field('Cliente', search), results);
  void act(null, look);
}
function renderNewClient(text) {
  const isPhone = /^[+\d\s]+$/.test(text);
  const name = el('input', { id: 'newClientName', maxLength: 120, value: isPhone ? '' : text });
  const phone = el('input', { id: 'newClientPhone', inputMode: 'tel', maxLength: 40, value: isPhone ? text : '', placeholder: '333 123 4567' });
  const create = button('Aggiungi cliente', async () => {
    try {
      const saved = await db('db_client_create', { method: 'POST', body: { name: name.value, phone: phone.value } });
      Booking.client = { client_id: saved.id, full_name: name.value.trim(), phone: saved.phone };
    } catch (error) {
      if (error.code !== 'client_phone_exists') throw error;
      Booking.client = { client_id: error.data.client.id, full_name: error.data.client.name };
      toast(`Quel numero è già di ${error.data.client.name}: l’ho scelto io.`);
    }
    renderClientPicker();
  }, { class: 'primary' });
  fill($('bookingClient'), el('div', { class: 'field-row' }, field('Nome e cognome', name), field('Telefono', phone)),
    el('div', { class: 'actions' }, create, button('Torna alla ricerca', renderClientPicker, { class: 'quiet' })));
  (isPhone ? name : phone).focus();
}

async function saveBooking() {
  if (!Booking.client) throw new Error('Scegli il cliente.');
  if (!Booking.services.length) throw new Error('Scegli almeno un servizio.');
  const row = Booking.editing;
  const body = { clientId: Number(Booking.client.client_id), professionalId: Number($('bookingPro').value), serviceIds: Booking.services, startTime: `${$('bookingDay').value}T${$('bookingTime').value}` };
  if (row) Object.assign(body, { id: Number(row.appointment_id), updatedAt: row.updated_at });
  const { id } = await db('db_appointment_save', { method: 'POST', body });
  const day = $('bookingDay').value, at = $('bookingTime').value, name = Booking.client.full_name;
  const moved = row && (isoDay(row.start_time) !== day || time(row.start_time) !== at) && Booking.client.phone;
  Live.mine.add(Number(id));
  if (!row) hideSlip(id);
  Agenda.day = day;
  Agenda.view = 'day';
  closeSheet();
  if (APP.page !== 'agenda') await goTo('agenda'); else await loadAgenda({ quiet: true });
  if (row) toast('Modificato. Aggiorno anche Google Calendar.');
  else { Agenda.fresh.add(Number(id)); toast(`${name}, ${day === isoDay() ? 'oggi' : FORMATS.short.format(noon(day))} alle ${at}`, false, { fresh: true, also: () => landBooking(id, name) }); }
  if (moved) {
    openSheet('Avviso su WhatsApp?', el('p', { text: `${name} non sa ancora del nuovo orario: ${longDay(day).toLowerCase()} alle ${at}.` }),
      el('div', { class: 'actions' }, button('Avvisa', async () => { closeSheet(); await notifyClient({ appointment_id: id, client_name: name }, 'moved', 'Spostato.'); }, { class: 'primary' }), button('Non serve', closeSheet)));
  }
}
