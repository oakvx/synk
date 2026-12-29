'use strict';
/* clienti: elenco, scheda, note */

async function loadClients() {
  const { clients } = await bot(`/api/clients/search?q=${encodeURIComponent($('clientSearch').value.trim())}`);
  fill($('clientList'), ...clients.map(client => el('button', { type: 'button', class: 'row', on: { click: () => void act(null, () => openClient(client.client_id)) } },
    el('strong', { text: client.full_name }), el('time', { text: client.last_visit ? FORMATS.short.format(new Date(client.last_visit)) : '' }), el('small', { text: phoneLabel(client.phone) || 'Senza telefono' }))),
  ...(clients.length ? [] : [empty($('clientSearch').value ? 'Nessuno con questo nome o numero.' : 'I clienti compaiono qui dopo la prima prenotazione, su WhatsApp o dall’agenda.')]));
}
async function openClient(id) {
  const { client } = await bot(`/api/client?id=${Number(id)}`);
  const name = el('input', { value: client.full_name, maxLength: 120, required: true });
  const phone = el('input', { value: phoneLabel(client.phone), inputMode: 'tel', maxLength: 40 });
  const note = el('textarea', { rows: 3, maxLength: 1000, value: client.note, placeholder: 'Preferenze, cose da ricordare' });
  const save = el('button', { type: 'submit', class: 'primary', text: 'Salva' });
  const form = el('form', { class: 'form' }, el('div', { class: 'field-row' }, field('Nome e cognome', name), field('Telefono', phone)),
    field('Note per la squadra', note, 'Restano su questo computer. Il bot non le legge.'), el('div', { class: 'actions' }, save,
      button('Nuovo appuntamento', () => openBooking(null, { client })), client.phone && button('Scrivi', () => goTo(`messaggi/${client.phone}`))));
  form.addEventListener('submit', event => {
    event.preventDefault();
    void act(save, async () => {
      await db('db_client_update', { method: 'POST', body: { id: Number(client.client_id), name: name.value, phone: phone.value } });
      await bot('/api/client/note', { method: 'PUT', body: { id: Number(client.client_id), note: note.value } });
      toast('Scheda salvata.');
      await Promise.all([loadClients(), openClient(client.client_id)]);
    });
  });
  const total = Number(client.appointment_count);
  fill($('clientPanel'), el('h2', { text: client.full_name }), form,
    el('h3', { text: total === 1 ? '1 appuntamento' : `${total} appuntamenti` }),
    el('ul', { class: 'history' }, client.appointments.map(row => el('li', {},
      el('strong', { text: `${FORMATS.dayYear.format(new Date(row.start_time))}, ${time(row.start_time)}` }),
      el('span', { text: `${row.service_name}, ${row.professional_name}` }), STATUS_LABEL[row.status] && el('b', { class: 'tag', text: STATUS_LABEL[row.status] })))),
    total > client.appointments.length && el('p', { class: 'note', text: 'Ultimi 20.' }));
}
function newClientSheet() {
  const name = el('input', { maxLength: 120, required: true }), phone = el('input', { inputMode: 'tel', maxLength: 40, placeholder: '333 123 4567' });
  const save = el('button', { type: 'submit', class: 'primary', text: 'Aggiungi' });
  const form = el('form', { class: 'form' }, field('Nome e cognome', name), field('Telefono', phone), el('div', { class: 'actions' }, save));
  form.addEventListener('submit', event => {
    event.preventDefault();
    void act(save, async () => {
      const { id } = await db('db_client_create', { method: 'POST', body: { name: name.value, phone: phone.value } })
        .catch(error => { if (error.data?.client) throw new Error(`Quel numero è già di ${error.data.client.name}.`); throw error; });
      closeSheet();
      toast('Cliente aggiunto.');
      await Promise.all([loadClients(), openClient(id)]);
    });
  });
  openSheet('Nuovo cliente', form);
}

PAGES.clienti = { load: ({ quiet }) => (quiet ? undefined : loadClients()) };
document.addEventListener('DOMContentLoaded', () => {
  let timer;
  $('clientSearch').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => void act(null, loadClients), 180); });
  $('newClient').addEventListener('click', newClientSheet);
});
