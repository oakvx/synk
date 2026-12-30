'use strict';
/* synk, la dashboard: rotte, pagine e stato dei collegamenti. le parti comuni stanno in base.js */

const APP = { page: null, catalog: null, status: null };
const PAGES = {}; // ogni pagina si registra qui: { load, refreshEvery }

/** rotte php: agenda, clienti, catalogo */
const db = (route, options = {}) => request(`/?route=${encodeURIComponent(route)}${options.query ? `&${new URLSearchParams(options.query)}` : ''}`, options);
/** rotte del bot: messaggi, stato, impostazioni */
const bot = (path, options) => request(`/bridge.php?path=${encodeURIComponent(path)}`, options);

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
