'use strict';
/* lista d'attesa: solo con il consenso del cliente, al massimo 30 giorni */

async function loadWaitlist({ quiet = false } = {}) {
  const [{ requests }, choices] = await Promise.all([bot('/api/waitlist'), quiet ? null : bot('/api/waitlist/options')]);
  if (choices) {
    options($('synkWaitService'), choices.services, 'service_id', 'service_name', 'Scegli');
    options($('synkWaitProfessional'), choices.professionals, 'professional_id', 'full_name', 'Chiunque');
    $('waitFrom').value ||= isoDay();
    $('waitTo').value ||= addDays(isoDay(), 14);
  }
  fill($('waitlistRows'), ...requests.map(row => el('div', { class: 'row' },
    el('strong', { text: row.client_name || phoneLabel(row.chat_id) }), row.status === 'offered' ? el('b', { class: 'tag is-ask', text: 'Posto proposto' }) : el('span'),
    el('small', { text: `${row.service_name}, ${row.professional_name || 'chiunque'}. Dal ${FORMATS.short.format(new Date(row.earliest_at))} al ${FORMATS.short.format(new Date(row.latest_at))}` }),
    button('Togli', () => confirmSheet('Togliere dalla lista?', `${row.client_name || phoneLabel(row.chat_id)} non riceverà più proposte, per nessun servizio.`, 'Togli dalla lista', async () => {
      await bot('/api/waitlist/withdraw', { method: 'POST', body: { chatId: row.chat_id } });
      await loadWaitlist({ quiet: true });
    }), { class: 'quiet' }))),
  ...(requests.length ? [] : [empty('Nessuno in attesa.')]));
}
/** 333 123 4567 -> 393331234567, come fa il server per le schede */
function whatsappNumber(text) {
  const digits = text.replace(/\D/g, '').replace(/^00/, '');
  return !/^\s*(?:\+|00)/.test(text) && /^3\d{8,9}$/.test(digits) ? `39${digits}` : digits;
}

PAGES.attesa = { load: loadWaitlist, refreshEvery: 30000 };
document.addEventListener('DOMContentLoaded', () => {
  $('waitlistForm').addEventListener('submit', event => {
    event.preventDefault();
    void act(event.submitter, async () => {
      const from = $('waitFrom').value, today = isoDay();
      // si parte da adesso se il primo giorno e' oggi, e si comprende tutto l'ultimo
      const dates = await db('db_datetime', { query: { start: `${from}T00:01`, end: `${$('waitTo').value}T23:59` } });
      await bot('/api/waitlist/opt-in', { method: 'POST', body: {
        chatId: `${whatsappNumber($('waitPhone').value)}@c.us`, serviceId: Number($('synkWaitService').value),
        professionalId: $('synkWaitProfessional').value ? Number($('synkWaitProfessional').value) : null,
        earliestAt: from <= today ? new Date().toISOString() : dates.start, latestAt: dates.end, consent: $('waitConsent').checked } });
      $('waitPhone').value = '';
      $('waitConsent').checked = false;
      toast('In lista d’attesa.');
      await loadWaitlist({ quiet: true });
    });
  });
});
