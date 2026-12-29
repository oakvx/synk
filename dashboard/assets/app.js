'use strict';
/* synk, parti comuni: elementi, richieste, pagine, avvisi. nessun framework, nessun html da stringhe */

const $ = id => document.getElementById(id);
const APP = { page: null, catalog: null, status: null };
const PAGES = {}; // ogni pagina si registra qui: { load, refreshEvery }

/** crea un elemento. il testo passa sempre da textContent: un nome non puo' diventare codice */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') children.unshift(String(value));
    else if (key === 'on') for (const [event, handler] of Object.entries(value)) node.addEventListener(event, handler);
    else if (key === 'style') for (const [name, setting] of Object.entries(value)) node.style.setProperty(name, setting);
    else if (key in node && !key.startsWith('aria') && !key.startsWith('data-') && key !== 'list' && key !== 'form') node[key] = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  return fill(node, ...children);
}
/** sostituisce il contenuto. null e false si saltano: "condizione && elemento" si puo' scrivere ovunque */
function fill(node, ...children) {
  node.replaceChildren(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false));
  return node;
}
const empty = text => el('p', { class: 'empty', text });

// ---- date: l'agenda vive a roma anche se il browser no ----
const ROME = 'Europe/Rome';
const fmt = options => new Intl.DateTimeFormat('it-IT', { timeZone: ROME, ...options });
const FORMATS = {
  time: fmt({ hour: '2-digit', minute: '2-digit' }), day: fmt({ weekday: 'long', day: 'numeric', month: 'long' }),
  short: fmt({ weekday: 'short', day: 'numeric', month: 'short' }), weekday: fmt({ weekday: 'short' }),
  dayYear: fmt({ day: 'numeric', month: 'long', year: 'numeric' }),
};
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
const time = value => FORMATS.time.format(new Date(value));
const longDay = value => capital(FORMATS.day.format(value instanceof Date ? value : noon(value)));
/** "2026-12-30" a roma */
function isoDay(value = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: ROME, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
}
/** minuti dalla mezzanotte, a roma */
function minutesOf(value) { const [h, m] = time(value).split(':'); return Number(h) * 60 + Number(m); }
/** mezzogiorno utc di un giorno iso: lontano da ogni cambio dell'ora, va bene solo per i conti sui giorni */
const noon = iso => new Date(`${iso}T12:00:00Z`);
const addDays = (iso, days) => { const date = noon(iso); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
const weekdayOf = iso => noon(iso).getUTCDay() || 7; // lunedi 1, domenica 7
const mondayOf = iso => addDays(iso, 1 - weekdayOf(iso));
const clock = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const toMinutes = text => { const [h, m] = String(text || '').split(':'); return Number(h) * 60 + Number(m); };
const euro = value => value === null || value === undefined || value === '' ? '' :
  new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: Number(value) % 1 ? 2 : 0 }).format(Number(value));
function phoneLabel(digits) {
  const text = String(digits || '').replace(/@.*/, '');
  const italian = text.match(/^39(3\d\d)(\d{3})(\d+)$/);
  return italian ? `${italian[1]} ${italian[2]} ${italian[3]}` : text ? `+${text}` : '';
}
function duration(minutes) {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours && `${hours} h`, (rest || !hours) && `${rest} min`].filter(Boolean).join(' ');
}

// ---- errori detti in italiano, con cosa fare ----
const ERRORS = {
  login_required: 'La sessione è scaduta. Ricarica la pagina e accedi di nuovo.',
  csrf_invalid: 'La sessione non è più valida. Ricarica la pagina.',
  delivery_unknown: 'Non so se il messaggio è partito. Controlla su WhatsApp prima di rimandarlo.',
  client_not_ready: 'WhatsApp non è collegato. Ricollegalo da Impostazioni e riprova.',
  calendar_unavailable: 'Google Calendar non risponde: non ho salvato nulla. Riprova fra un minuto.',
  calendar_slot_occupied: 'Su Google Calendar c’è già un impegno a quell’ora.',
  calendar_reconciliation_required: 'L’agenda è sospesa dopo un ripristino. Chiama l’assistenza per riattivarla.',
  calendar_sync_pending_or_attention: 'Sto ancora aggiornando Google Calendar per questo appuntamento. Riprova fra qualche secondo.',
  calendar_link_requires_review: 'Questo appuntamento non è collegato a Google Calendar. Chiama l’assistenza.',
  conflict_reload_before_retry: 'In quell’orario c’è già un altro appuntamento.',
  appointment_changed_reload: 'Nel frattempo l’appuntamento è cambiato. Ho ricaricato l’agenda: riapri e riprova.',
  ambiguous_or_nonexistent_local_time: 'Quell’ora non esiste per il cambio dell’ora legale. Scegline un’altra.',
  outside_business_hours: 'A quell’ora siete chiusi.', salon_closed: 'Quel giorno siete chiusi.',
  lunch_break: 'L’appuntamento finisce nella pausa.', professional_unavailable: 'Quel giorno non lavora.',
  trattamento_non_abilitato_per_operatrice: 'Chi hai scelto non fa uno di questi servizi.',
  appointment_must_be_future: 'Quell’ora è già passata.',
  cannot_complete_future_appointment: 'L’appuntamento non è ancora cominciato.',
  move_future_appointments_before_calendar_change: 'Ha appuntamenti futuri: spostali o annullali prima di cambiare email o toglierla dalla squadra.',
  invalid_phone: 'Controlla il numero di telefono.', client_phone_exists: 'Questo numero è già di un altro cliente.',
  waitlist_request_invalid: 'Controlla numero, servizio e giorni (al massimo 30).',
  client_without_phone: 'Non ho un numero a cui scrivere: aggiungilo nella scheda del cliente.', send_failed: 'WhatsApp non ha accettato il messaggio. Riprova o scrivi dal telefono.',
  backup_unavailable: 'Non trovo le copie: il servizio che le crea non è partito. Riavvia synk.',
  bot_non_disponibile: 'Il programma principale non risponde. Se dura più di un minuto riavvia synk.',
  operation_unavailable: 'Il database non risponde. Riprova fra poco.',
};
const errorText = error => ERRORS[error?.code] || error?.message || 'Qualcosa non ha funzionato. Riprova.';

async function request(url, { method = 'GET', body } = {}) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 25000);
  try {
    const response = await fetch(url, {
      method, credentials: 'same-origin', cache: 'no-store', signal: abort.signal,
      headers: { Accept: 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || data.error) {
      throw Object.assign(new Error(ERRORS[data?.error] || `Operazione non riuscita (${data?.error || response.status}).`), { code: data?.error, data });
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError' || error instanceof TypeError) {
      throw new Error('Connessione interrotta. Ricarica prima di ripetere un salvataggio: potrebbe essere riuscito.');
    }
    throw error;
  } finally { clearTimeout(timer); }
}
/** rotte php: agenda, clienti, catalogo */
const db = (route, options = {}) => request(`/?route=${encodeURIComponent(route)}${options.query ? `&${new URLSearchParams(options.query)}` : ''}`, options);
/** rotte del bot: messaggi, stato, impostazioni */
const bot = (path, options) => request(`/bridge.php?path=${encodeURIComponent(path)}`, options);

// ---- azioni (gli avvisi, toast(), stanno in island.js) ----
/** esegue un'azione una volta sola: finche' lavora il pulsante resta spento */
async function act(button, work) {
  if (button?.disabled) return undefined;
  if (button) button.disabled = true;
  $('sheetError')?.remove();
  try { return await work(); }
  catch (error) { toast(errorText(error), true); return undefined; }
  finally { if (button) button.disabled = false; }
}
const button = (text, work, props = {}) => {
  const node = el('button', { type: 'button', text, ...props });
  node.addEventListener('click', () => void act(node, work));
  return node;
};

/** finestra unica: dettagli, moduli, conferme. nasce dall'isola, larga com'e' in quel momento */
function openSheet(title, ...content) {
  const sheet = $('sheet');
  sheet.style.setProperty('--from', `${$('island').offsetWidth || 400}px`);
  fill(sheet, 
    el('header', { class: 'sheet-head' }, el('h2', { id: 'sheetTitle', text: title }), button('Chiudi', closeSheet, { class: 'quiet' })),
    ...content);
  if (!sheet.open) sheet.showModal();
  sheet.querySelector('input:not([type="checkbox"]), .primary, .danger')?.focus({ preventScroll: true });
}
function closeSheet() { if ($('sheet').open) $('sheet').close(); }
/** domanda si/no con le parole dell'azione, non "ok" e "annulla" */
function confirmSheet(title, text, yes, work, { danger = true } = {}) {
  openSheet(title, el('p', { text }), el('div', { class: 'actions' },
    button(yes, async () => { await work(); closeSheet(); }, { class: danger ? 'danger' : 'primary' }), button('Lascia così', closeSheet)));
}

function field(label, control, hint) {
  return el('label', { class: 'field' }, label, control, hint && el('small', { text: hint }));
}
function options(select, rows, value, label, first) {
  fill(select, ...(first === undefined ? [] : [el('option', { value: '', text: first })]),
    ...rows.map(row => el('option', { value: row[value], text: row[label] })));
  return select;
}
async function catalog(force = false) {
  if (!APP.catalog || force) APP.catalog = await db('db_catalog');
  return APP.catalog;
}

// ---- pagine ----
let pageTimer;
async function showPage(name, { quiet = false } = {}) {
  const [page] = String(name || '').split('/');
  const target = PAGES[page] ? page : 'agenda';
  const changed = APP.page !== target;
  APP.page = target;
  for (const section of document.querySelectorAll('[data-section]')) section.hidden = section.dataset.section !== target;
  for (const link of document.querySelectorAll('#island [data-page]')) {
    if (link.dataset.page !== target) { link.removeAttribute('aria-current'); continue; }
    link.setAttribute('aria-current', 'page');
    link.parentNode.scrollLeft = link.offsetLeft - (link.parentNode.clientWidth - link.offsetWidth) / 2; // sul telefono il menu scorre
  }
  document.title = `${document.querySelector(`#island [data-page="${target}"]`)?.firstChild.textContent.trim() || 'synk'} · synk`;
  if (changed) window.scrollTo?.(0, 0);
  clearInterval(pageTimer);
  if (PAGES[target].refreshEvery) pageTimer = setInterval(() => { if (!document.hidden && !$('sheet').open) void showPage(APP.page, { quiet: true }); }, PAGES[target].refreshEvery);
  try {
    await PAGES[target].load({ quiet });
    $('pageError').hidden = true;
  } catch (error) {
    if (APP.page !== target) return;
    $('pageError').textContent = errorText(error);
    $('pageError').hidden = false;
  }
}
const goTo = page => { if (location.hash === `#${page}`) return showPage(page); location.hash = page; return undefined; };

/** stato dei collegamenti. se va tutto bene non si dice niente: l'isola mostra il prossimo appuntamento */
async function loadStatus() {
  let status;
  try { status = await bot('/api/operations'); }
  catch (error) { status = { down: true, reason: errorText(error) }; }
  APP.status = status;
  const calendarBad = status.calendarMaintenance || status.syncStatus === 'error' || status.backlog?.some(row => row.status === 'attention');
  const banner = $('banner');
  const say = text => { fill(banner, el('p', { text })); banner.hidden = false; };
  if (status.down) say(status.reason);
  else if (status.calendarMaintenance) say('L’agenda è sospesa dopo un ripristino: prenotazioni e modifiche sono ferme finché l’assistenza non la riattiva.');
  else banner.hidden = true;
  islandNext({ alert: status.down ? { text: 'synk non risponde', page: 'impostazioni' } : !status.whatsapp ? { text: 'WhatsApp scollegato', page: 'impostazioni' } :
    calendarBad ? { text: 'Google da controllare', page: 'impostazioni' } : null });
  const waiting = Number(status.humanRequests) || 0;
  $('navMessages').hidden = !waiting;
  $('navMessages').textContent = waiting;
  $('navMessages').title = waiting === 1 ? '1 cliente chiede di parlare con te' : `${waiting} clienti chiedono di parlare con te`;
  islandFit();
  if (APP.page !== 'agenda') await refreshToday().catch(() => {});
}

document.addEventListener('DOMContentLoaded', () => {
  window.addEventListener('hashchange', () => void showPage(location.hash.slice(1)));
  $('sheet').addEventListener('click', event => { if (event.target === $('sheet')) closeSheet(); });
  void showPage(location.hash.slice(1));
  void loadStatus();
  setInterval(() => { if (!document.hidden) void loadStatus(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { void loadStatus(); if (!$('sheet').open) void showPage(APP.page, { quiet: true }); } });
});
