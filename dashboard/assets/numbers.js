'use strict';
/* i numeri del mese: solo totali, contati dal bot (src/services/analytics.js). niente nomi, niente classifiche fra chi lavora */

const COUNT = new Intl.NumberFormat('it-IT');
const MONTHS = { long: fmt({ month: 'long' }), year: fmt({ month: 'long', year: 'numeric' }), short: fmt({ month: 'short' }) };
const monthDay = month => noon(`${month}-15`);
const monthName = (month, style = 'year') => MONTHS[style].format(monthDay(month));
const nextMonth = (month, step) => { const date = monthDay(month); date.setUTCMonth(date.getUTCMonth() + step); return date.toISOString().slice(0, 7); };
const WEEKDAYS = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
/** 1 disdetto, 2 disdetti */
const some = (n, one, many) => `${COUNT.format(n)} ${n === 1 ? one : many}`;
const visits = n => some(n, 'appuntamento', 'appuntamenti');

let numbersAsked = 0;
async function loadNumbers() {
  const asked = ++numbersAsked, today = isoDay().slice(0, 7), wanted = location.hash.split('/')[1];
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(wanted || '') && wanted <= today ? wanted : today;
  drawMonthPicker(month, today, null);
  $('numbersBody').setAttribute('aria-busy', 'true'); // i numeri di prima restano, sbiaditi, finche' non arrivano i nuovi
  try {
    const data = await bot(`/api/analytics?month=${month}`);
    if (asked !== numbersAsked) return;
    drawMonthPicker(month, today, data.first);
    drawNumbers(data);
  } catch (error) {
    if (asked === numbersAsked) fill($('numbersBody')); // meglio niente che i numeri del mese sbagliato
    throw error;
  } finally { if (asked === numbersAsked) $('numbersBody').removeAttribute('aria-busy'); }
}

function drawMonthPicker(month, today, first) {
  const step = (label, target, ok, sign) => el('button', { type: 'button', class: 'step', 'aria-label': label, disabled: !ok, text: sign, on: { click: () => goTo(target === today ? 'numeri' : `numeri/${target}`) } });
  fill($('numbersMonth'), step('Mese precedente', nextMonth(month, -1), Boolean(first) && month > first, '‹'),
    el('strong', { 'aria-live': 'polite', text: capital(monthName(month)) }), step('Mese successivo', nextMonth(month, 1), month < today, '›'));
}

function drawNumbers(data) {
  if (!data.first) return fill($('numbersBody'), empty('I numeri cominciano dal primo appuntamento già passato. Torna fra qualche giorno.'));
  return fill($('numbersBody'), el('div', { class: 'tiles' }, tiles(data)),
    el('div', { class: 'charts' }, el('div', {}, monthsPaper(data), fillPaper(data.fill)), el('div', {}, servicesPaper(data), listPaper(data))));
}

/** "6 in più di novembre, alla stessa data" */
function compared(data, key) {
  const { now, before, current } = data, gap = now[key] - before[key], than = monthName(before.month, 'long');
  if (!before.kept) return null;
  return `${gap === 0 ? `Come a ${than}` : `${COUNT.format(Math.abs(gap))} in ${gap > 0 ? 'più' : 'meno'} di ${than}`}${current ? ', alla stessa data' : ''}.`;
}
function tiles(data) {
  const { now, before, current, month, first } = data, booked = now.kept + now.cancelled + now.missed;
  const tile = (title, value, ...notes) => el('article', { class: 'paper tile' }, el('h2', { text: title }), el('p', { class: 'figure', text: COUNT.format(value) }), notes.filter(Boolean).map(text => el('p', { class: 'note', text })));
  return [
    tile('Appuntamenti', now.kept, compared(data, 'kept'), current && now.ahead > 0 && `${some(now.ahead, 'altro già segnato', 'altri già segnati')} da qui a fine mese.`),
    tile('Disdetti', now.cancelled, booked > 0 && `Su ${COUNT.format(booked)} segnati.`, before.kept > 0 && `A ${monthName(before.month, 'long')} ${before.cancelled === 1 ? 'era' : 'erano'} ${COUNT.format(before.cancelled)}.`),
    tile('Non sono venuti', now.missed, now.missed ? 'Senza avvisare.' : 'Conta quelli segnati «Non è venuto» in agenda.', before.kept > 0 && `A ${monthName(before.month, 'long')} ${before.missed === 1 ? 'era' : 'erano'} ${COUNT.format(before.missed)}.`),
    tile('Clienti', now.clients, now.clients > 0 && (now.fresh === now.clients ? 'Tutti nuovi.' : `${some(now.fresh, 'nuovo', 'nuovi')}, ${some(now.clients - now.fresh, 'già venuto', 'già venuti')} prima.`),
      month < nextMonth(first, 3) && `synk conta da ${monthName(first)}: chi veniva già prima risulta nuovo.`),
  ];
}

/** il passo "tondo" di una scala: 1, 2, 5, 10, 20, 50... */
function roundStep(max) {
  const raw = Math.max(1, max / 3), size = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map(n => n * size).find(step => step >= raw && Number.isInteger(step));
}
function monthsPaper(data) {
  const { months, month: chosen } = data, tip = row => `${visits(row.kept)}, ${some(row.cancelled, 'disdetto', 'disdetti')}, ${some(row.missed, 'non venuto', 'non venuti')}`;
  if (months.length < 2) return el('article', { class: 'paper' }, el('h2', { text: 'Mese per mese' }), empty('Dal mese prossimo qui vedi come va rispetto a questo.'));
  const step = roundStep(Math.max(...months.map(row => row.kept))), top = Math.max(1, Math.ceil(Math.max(...months.map(row => row.kept)) / step)) * step;
  const today = isoDay().slice(0, 7);
  return el('article', { class: 'paper' }, el('h2', { text: 'Mese per mese' }), el('p', { class: 'note', text: `Appuntamenti fatti. ${months.at(-1).month === today ? `${capital(monthName(today, 'long'))} è contato fino a oggi. ` : ''}Premi un mese per vederlo.` }),
    el('div', { class: 'columns', style: { '--bars': months.length } },
      Array.from({ length: top / step + 1 }, (_, i) => el('span', { class: 'rule', 'aria-hidden': 'true', style: { '--at': i * step / top }, text: COUNT.format(i * step) })),
      months.map(row => el('button', { type: 'button', class: 'column', 'aria-pressed': String(row.month === chosen), 'aria-label': `${capital(monthName(row.month))}: ${tip(row)}`, 'data-tip': `${capital(monthName(row.month))}\n${tip(row)}`,
        style: { '--size': row.kept / top }, on: { click: () => goTo(row.month === today ? 'numeri' : `numeri/${row.month}`) } },
        el('i', {}, row.month === chosen && el('b', { text: COUNT.format(row.kept) })), el('span', {}, monthName(row.month, 'short'), row.month.endsWith('-01') && el('small', { text: row.month.slice(0, 4) }))))),
    el('details', {}, el('summary', { text: 'Vedi in tabella' }), el('table', { class: 'as-table' }, el('thead', {}, el('tr', {}, ['Mese', 'Fatti', 'Disdetti', 'Non venuti'].map(text => el('th', { scope: 'col', text })))),
      el('tbody', {}, months.toReversed().map(row => el('tr', {}, el('th', { scope: 'row', text: capital(monthName(row.month)) }), [row.kept, row.cancelled, row.missed].map(n => el('td', { text: COUNT.format(n) }))))))));
}

function servicesPaper(data) {
  const rows = data.services, top = rows[0]?.count || 1, shown = rows.slice(0, 7), rest = rows.slice(7);
  const line = row => el('li', { style: { '--size': row.count / top } }, el('span', { text: row.name }), el('strong', { text: COUNT.format(row.count) }), el('i', { 'aria-hidden': 'true' }));
  return el('article', { class: 'paper' }, el('h2', { text: 'Servizi più richiesti' }),
    rows.length ? el('ol', { class: 'ranking' }, shown.map(line)) : empty('Nessun appuntamento con un servizio in questo mese.'),
    rest.length > 0 && el('details', {}, el('summary', { text: rest.length === 1 ? 'E un altro servizio' : `E altri ${rest.length} servizi` }), el('ol', { class: 'ranking' }, rest.map(line))));
}

function fillPaper(rate) {
  const paper = (...content) => el('article', { class: 'paper' }, el('h2', { text: 'Quando siete pieni' }), content);
  if (!rate) return paper(empty('Servono almeno un giorno di lavoro già passato, gli orari e una persona nella squadra.'));
  const moment = part => `${WEEKDAYS[part.weekday - 1]} ${part.half}`, level = percent => Math.min(4, Math.floor(percent / 20));
  const table = el('table', { class: 'as-table heat' }, el('thead', {}, el('tr', {}, el('td'), rate.days.map(day => el('th', { scope: 'col', 'aria-label': WEEKDAYS[day.weekday - 1], text: WEEKDAYS[day.weekday - 1].slice(0, 3) })))),
    el('tbody', {}, rate.hours.map((hour, i) => el('tr', {}, el('th', { scope: 'row', text: clock(hour * 60) }), rate.days.map(day => {
      const percent = day.cells[i], when = `${capital(WEEKDAYS[day.weekday - 1])} dalle ${hour} alle ${hour + 1}`;
      return percent === null ? el('td', {}, el('span', { class: 'visually-hidden', text: 'chiuso' })) :
        el('td', { class: `level-${level(percent)}`, 'data-tip': `${when}\npieno al ${percent}%` }, el('span', { text: `${percent}%` }));
    })))));
  const toggle = el('button', { type: 'button', class: 'quiet', 'aria-pressed': 'false', text: 'Mostra le percentuali', on: { click: () => {
    const on = table.classList.toggle('show-values');
    toggle.setAttribute('aria-pressed', String(on)); toggle.textContent = on ? 'Nascondi le percentuali' : 'Mostra le percentuali';
  } } });
  return paper(
    rate.fullest ? el('p', {}, 'Il momento più pieno è ', el('strong', { text: moment(rate.fullest) }), `, al ${rate.fullest.percent}%. Quello da riempire è `, el('strong', { text: moment(rate.emptiest) }), `, al ${rate.emptiest.percent}%.`) :
      el('p', { text: 'Ci sono ancora pochi appuntamenti per dire qual è il momento più pieno.' }),
    table, el('div', { class: 'heat-foot' }, el('p', { class: 'scale', 'aria-hidden': 'true' }, 'vuoto', [0, 1, 2, 3, 4].map(n => el('i', { class: `level-${n}` })), 'pieno'), toggle),
    el('p', { class: 'note', text: `Dal ${FORMATS.dayYear.format(noon(rate.from))} al ${FORMATS.dayYear.format(noon(rate.to))}, con gli orari e la squadra di adesso. Ferie e chiusure non contano come ore vuote.` }));
}

function listPaper({ now }) {
  if (!now.kept || now.unpriced === now.kept) return null;
  return el('article', { class: 'paper' }, el('h2', { text: 'Stima a listino' }), el('p', { class: 'figure', text: `circa ${euro(Math.round(now.value))}` }),
    el('p', { class: 'note', text: 'Non è l’incasso: è la somma dei prezzi di oggi per i servizi fatti. Sconti, prodotti e conti diversi synk non li conosce.' }),
    now.unpriced > 0 && el('p', { class: 'note', text: `${now.unpriced === 1 ? '1 appuntamento non ha' : `${COUNT.format(now.unpriced)} appuntamenti non hanno`} un prezzo e ${now.unpriced === 1 ? 'resta' : 'restano'} fuori.` }));
}

// ---- il cartellino che spiega una colonna o un'ora: sta fuori dal foglio, che altrimenti lo taglierebbe ----
function showTip(target) {
  const tip = $('tip'), box = target?.getBoundingClientRect();
  if (!target) { tip.hidden = true; return; }
  const [title, text] = target.dataset.tip.split('\n');
  fill(tip, el('strong', { text }), el('span', { text: title }));
  tip.hidden = false;
  const left = Math.max(8, Math.min(box.left + box.width / 2 - tip.offsetWidth / 2, document.documentElement.clientWidth - tip.offsetWidth - 8));
  const above = box.top - tip.offsetHeight - 8;
  tip.style.left = `${left}px`; tip.style.top = `${above > 70 ? above : box.bottom + 8}px`; // sopra ci vive l'isola
}
document.addEventListener('DOMContentLoaded', () => {
  const page = $('numbersBody'), near = event => event.target.closest?.('[data-tip]');
  page.addEventListener('pointerover', event => showTip(near(event)));
  page.addEventListener('pointerleave', () => showTip(null));
  page.addEventListener('focusin', event => showTip(event.target.matches(':focus-visible') ? near(event) : null));
  page.addEventListener('focusout', () => showTip(null));
  window.addEventListener('scroll', () => showTip(null), { passive: true });
  window.addEventListener('hashchange', () => showTip(null));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') showTip(null); });
});

PAGES.numeri = { load: loadNumbers };
