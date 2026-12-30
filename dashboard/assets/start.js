'use strict';
/* la prima volta: whatsapp, calendari, squadra, una prova. si puo' uscire quando si vuole e riaprirla dalle impostazioni */

async function loadStart({ quiet = false } = {}) {
  const jobs = [loadWhatsapp($('startWhatsapp')).then(connected => drawTry(connected))];
  if (!quiet) jobs.push(drawCalendars(), drawTeam());
  await Promise.all(jobs);
}
const CALENDAR_ACCESS = { ok: ['A posto', 'is-good'], readonly: ['Manca il permesso di modificare', 'is-bad'], missing: ['Non condiviso', 'is-bad'], error: ['Non verificato', ''] };
async function drawCalendars() {
  const panel = $('startCalendars'), title = el('h2', { text: 'Google Calendar' }), again = button('Ricontrolla', drawCalendars);
  fill(panel, title, empty('Controllo i calendari uno per uno…'));
  try {
    const report = await bot('/api/calendar/access');
    const bad = report.people.some(person => person.access !== 'ok');
    fill(panel, title, !report.people.length ? [el('p', { text: 'Prima aggiungi chi lavora con te: ognuno ha il suo calendario.' }), el('div', { class: 'actions' }, button('Vai alla squadra', () => goTo('attivita/squadra')))] : [
      el('p', { text: bad ? 'Ogni persona condivide il suo Google Calendar con synk, una volta sola:' : 'synk legge e scrive nei calendari di tutti.' }),
      bad && el('ol', { class: 'steps' }, el('li', { text: 'Apre calendar.google.com dal computer, poi Impostazioni e condivisione del suo calendario.' }),
        el('li', {}, 'In «Condividi con persone specifiche» aggiunge ', el('strong', { class: 'copy', text: report.shareWith || 'l’indirizzo di synk' }), report.shareWith && navigator.clipboard && button('Copia', async () => { await navigator.clipboard.writeText(report.shareWith); toast('Copiato.'); }, { class: 'quiet' })), el('li', { text: 'Sceglie «Apportare modifiche agli eventi».' })),
      el('div', { class: 'rows' }, report.people.map(person => el('div', { class: 'row' }, el('strong', { text: person.name }), el('b', { class: `tag ${CALENDAR_ACCESS[person.access]?.[1] ?? ''}`, text: CALENDAR_ACCESS[person.access]?.[0] ?? 'Non verificato' }), el('small', { text: person.calendar || 'Manca l’email del calendario' })))),
      bad && el('div', { class: 'actions' }, again)]);
  } catch (error) { fill(panel, title, empty(errorText(error)), el('div', { class: 'actions' }, again)); }
}
async function drawTeam() {
  const panel = $('startTeam');
  const team = APP.team = await db('db_team');
  if (team.mode === null) { fill(panel, askTeam(drawTeam)); return; }
  const people = team.people.filter(person => person.active), linked = people.filter(person => person.devices.length);
  fill(panel, el('h2', { text: team.mode === 'solo' ? 'L’agenda sul tuo telefono' : 'Un telefono per ognuno' }),
    el('p', { text: team.mode === 'solo' ? 'Se vuoi, vedi e segni gli appuntamenti anche dal tuo telefono.' : 'Ognuno inquadra il suo codice e vede la sua agenda. Funziona sul Wi‑Fi dell’attività, con questo computer acceso.' }),
    el('div', { class: 'rows' }, people.map(person => el('div', { class: 'row' }, el('strong', { text: person.name }), person.devices.length ? el('b', { class: 'tag is-good', text: 'Collegato' }) : button('Collega', () => pairPhone(person, drawTeam)), el('small', { text: roleText(person.role) })))),
    el('div', { class: 'actions' }, button('Cambia chi vede cosa', () => goTo('attivita/squadra'), { class: 'quiet' }), team.mode === 'solo' && button('Siamo in più', async () => { await saveStart({ mode: 'squadra' }); await drawTeam(); }, { class: 'quiet' })), linked.length === people.length && people.length > 0 && el('p', { class: 'note', text: 'Tutti collegati.' }));
}
function drawTry(connected) {
  fill($('startTry'), el('h2', { text: 'Fai una prova' }), connected ? [el('p', { text: 'Da un altro telefono scrivi al numero dell’attività «vorrei un appuntamento domani» e prenota davvero: lo vedi arrivare qui in alto. Poi disdicilo dall’agenda.' }), el('div', { class: 'actions' }, button('Guarda i messaggi', () => goTo('messaggi')))] :
    el('p', { text: 'Appena WhatsApp è collegato, scrivi da un altro telefono e prenota: ti dico qui come va.' }));
}

/** all'apertura: la prima volta la guida, dopo l'aggiornamento una domanda sola, poi piu' niente */
async function greet() {
  const team = APP.team = await db('db_team');
  if (team.guideDone === false && !location.hash) { await goTo('inizio'); return; }
  if (team.guideDone !== true || team.mode !== null || !team.people.length || APP.page === 'inizio') return;
  let answered;
  const hold = Promise.race([new Promise(resolve => { answered = resolve; }), wait(60000)]);
  const answer = (mode, then) => async () => { await saveStart({ mode }); answered(); if (then) await goTo(then); };
  islandPush({ kind: 'ask', ms: 0, hold, run() {
    fill($('islandAsk'), el('h2', { text: 'Lavorate in più di uno?' }), el('p', { text: 'Adesso ognuno può vedere la sua agenda dal suo telefono.' }),
      el('div', { class: 'actions' }, button('Siamo in più', answer('squadra', 'attivita/squadra'), { class: 'primary' }), button('Lavoro da solo', answer('solo')), button('Dopo', answered, { class: 'quiet' })));
    return 'ask';
  } });
}
PAGES.inizio = { load: loadStart, refreshEvery: 8000 };
document.addEventListener('DOMContentLoaded', () => {
  $('startDone').addEventListener('click', event => void act(event.currentTarget, async () => { await saveStart({ done: true }); await goTo('agenda'); }));
  void greet().catch(() => { /* lo stato dei collegamenti lo dice gia' l'isola */ });
});
