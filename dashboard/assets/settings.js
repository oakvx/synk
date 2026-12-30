'use strict';
/* impostazioni: collegamento whatsapp, testi del bot, questo schermo, cose da controllare, copie, dati tecnici */

let qrTimer;
async function loadSettings({ quiet = false } = {}) {
  void loadWhatsapp();
  clearInterval(qrTimer);
  qrTimer = setInterval(() => { if (APP.page !== 'impostazioni') clearInterval(qrTimer); else if (!document.hidden) void loadWhatsapp(); }, 8000);
  void loadOnboarding();
  void loadChecks().catch(error => fill($('checksPanel'), el('h2', { text: 'Da controllare' }), empty(errorText(error))));
  void loadBackups();
  void loadTechnical();
  if (quiet) return;
  const { settings } = await bot('/api/settings');
  for (const input of $('settingsForm').querySelectorAll('[name]')) { if (input.type === 'checkbox') input.checked = settings[input.name] === '1'; else input.value = settings[input.name] || ''; }
}

/** lo stesso riquadro sta nelle impostazioni e nella guida iniziale. dice se e' collegato */
async function loadWhatsapp(panel = $('whatsappPanel')) {
  try {
    const session = await bot('/api/session/qr');
    const status = APP.status || {};
    if (session.connected) {
      fill(panel, el('h2', { text: 'WhatsApp è collegato' }), el('p', { text: `Il bot risponde ai clienti.${status.whatsappSince ? ` Attivo da ${FORMATS.short.format(new Date(status.whatsappSince))}, ${time(status.whatsappSince)}.` : ''}` }),
        el('p', { class: 'note', text: 'Per scollegarlo apri WhatsApp sul telefono dell’attività, Dispositivi collegati.' }));
    } else if (safeQr(session.qr)) {
      fill(panel, el('div', { class: 'qr' }, el('img', { src: session.qr, alt: 'Codice QR per collegare WhatsApp', width: 240, height: 240 }),
        el('div', {}, el('h2', { text: 'Collega WhatsApp' }), el('ol', {}, ['Prendi il telefono dell’attività e apri WhatsApp.', 'Vai in Impostazioni, Dispositivi collegati.', 'Tocca Collega un dispositivo e inquadra il codice.'].map(text => el('li', { text }))),
          el('p', { class: 'note', text: 'Chi inquadra questo codice legge i tuoi messaggi: non fotografarlo e non mandarlo a nessuno.' }))));
    } else {
      fill(panel, el('h2', { text: 'WhatsApp è scollegato' }), el('p', { text: status.whatsappRetryAt ? `Riprovo da solo alle ${time(status.whatsappRetryAt)}. Se serve, qui compare il codice da inquadrare.` : 'Sto preparando il codice da inquadrare: può volerci un minuto.' }));
    }
    return session.connected === true;
  } catch (error) { fill(panel, el('h2', { text: 'WhatsApp' }), empty(errorText(error))); return false; }
}

/** solo quello che richiede una persona. vuoto e' la situazione normale */
async function loadChecks() {
  const data = await bot('/api/operations');
  const item = (title, text, ...actions) => el('div', { class: 'row' }, el('strong', { text: title }), el('span'), el('small', { text }), ...actions);
  const review = request => {
    const close = button('Fatto', () => confirmSheet('Chiudere la richiesta?', 'Conferma di aver tolto i dati del cliente anche da Google Calendar e da WhatsApp, dove la legge lo consente.', 'Chiudi richiesta', async () => {
      await bot('/api/privacy/request/review', { method: 'POST', body: { requestId: Number(request.request_id), status: 'closed' } });
      await loadChecks();
    }, { danger: false }));
    return item('Richiesta di cancellazione dati', `Del ${FORMATS.short.format(new Date(request.requested_at))}. I messaggi li ho già eliminati: restano da vedere appuntamenti, Google e WhatsApp.`, close);
  };
  const rows = [
    ...(data.incidents?.calendar || []).map(job => item('Google Calendar non aggiornato', `Operazione ${job.job_id}, ${job.attempts} tentativi: ${job.last_error || 'errore di Google'}. Serve l’assistenza.`)),
    ...(data.incidents?.conflicts || []).map(conflict => item('Modifica su Google da verificare', `Vista il ${FORMATS.short.format(new Date(conflict.last_seen_at))}: ${conflict.reason}. L’agenda di synk non è cambiata.`)),
    ...(data.incidents?.sagas || []).map(saga => item('Prenotazione interrotta a metà', `Del ${FORMATS.short.format(new Date(saga.updated_at))}. Controlla su Google Calendar che non ci sia un evento doppio.`)),
    ...(data.incidents?.privacy || []).map(review),
  ];
  fill($('checksPanel'), el('h2', { text: 'Da controllare' }), rows.length ? el('div', { class: 'rows' }, rows) : empty('Niente in sospeso.'));
}

async function loadBackups() {
  const body = await bot('/api/backups').then(({ backups }) => (backups.length ? el('div', { class: 'rows' }, backups.map(backup => {
    const [, y, m, d, hh, mm] = backup.name.match(/synk-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)/) || [];
    const link = el('a', { href: `/bridge.php?path=${encodeURIComponent(`/api/backups/download?name=${encodeURIComponent(backup.name)}`)}`, download: backup.name, text: 'Scarica' });
    return el('div', { class: 'row' }, el('strong', { text: `${longDay(`${y}-${m}-${d}`)}, ${hh}:${mm}` }), link, el('small', { text: `${(backup.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB` }));
  })) : empty('Ancora nessuna copia: la prima arriva entro un giorno dall’installazione.')), error => empty(errorText(error)));
  fill($('backupPanel'), el('h2', { text: 'Copie di sicurezza' }),
    el('p', { class: 'note', text: 'Una al giorno, le ultime due settimane. Il file contiene nomi e telefoni e non è protetto: se lo scarichi, tienilo su una chiavetta cifrata.' }), body);
}

async function loadTechnical() {
  const [info, ai] = await Promise.all([bot('/diagnostics').catch(() => null), bot('/api/ai').catch(() => null)]);
  const facts = [['Versione', document.querySelector('meta[name="synk-version"]').content], ['Licenza', info?.licenseStatus === 'valid' ? 'valida' : info?.licenseStatus],
    ['Database', info && (info.databaseReady ? 'risponde' : 'non risponde')], ['Lettura da Google Calendar', info?.lastInboundSyncStatus],
    ['Risposte con AI locale', ai && (!ai.enabled ? 'spente' : ai.available ? 'attive' : 'il modello non risponde')]].filter(([, value]) => value);
  fill($('technicalPanel'), el('h2', { text: 'Informazioni tecniche' }), el('dl', { class: 'facts' }, facts.map(([label, value]) => [el('dt', { text: label }), el('dd', { text: value })])),
    el('p', { class: 'note', text: 'Per l’assistenza apri INSTALLA_SYNK e scegli Crea report: raccoglie solo stati tecnici, mai dati dei clienti.' }));
}

/** scelte di questo browser, non dell'attivita': il computer in ufficio e quello al banco possono differire */
function setupScreen() {
  const theme = document.documentElement.dataset.theme || 'chiaro';
  for (const input of document.querySelectorAll('[name="theme"]')) {
    input.checked = input.value === theme;
    input.addEventListener('change', () => { document.documentElement.dataset.theme = input.value; try { localStorage.setItem('synk.theme', input.value); } catch { /* vale fino alla chiusura */ } });
  }
  $('liveToggle').checked = liveMessages.on;
  $('liveToggle').addEventListener('change', () => { liveMessages.on = $('liveToggle').checked; });
}

PAGES.impostazioni = { load: loadSettings, refreshEvery: 60000 };
document.addEventListener('DOMContentLoaded', () => {
  setupScreen();
  $('settingsForm').addEventListener('submit', event => {
    event.preventDefault();
    void act(event.submitter, async () => {
      const { settings } = await bot('/api/settings');
      for (const input of $('settingsForm').querySelectorAll('[name]')) {
        const value = input.type === 'checkbox' ? (input.checked ? '1' : '0') : input.value.trim();
        if (value !== (settings[input.name] || (input.type === 'checkbox' ? '0' : ''))) await bot('/api/settings', { method: 'PUT', body: { key: input.name, value } });
      }
      toast('Salvato. I messaggi cambiano entro un minuto e mezzo.');
    });
  });
});
