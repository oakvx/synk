'use strict';
/* dal vivo: chiede al bot cosa e' successo e lo racconta nell'isola. prenotazioni sempre, messaggi solo se accesi */

const Live = { cursor: '', running: false, mine: new Set() };
const liveMessages = { get on() { try { return localStorage.getItem('synk.live') !== 'off'; } catch { return true; } }, set on(value) { try { localStorage.setItem('synk.live', value ? 'on' : 'off'); } catch { /* vale fino alla chiusura */ } } };

async function liveTick() {
  if (Live.running || document.hidden) return;
  Live.running = true;
  try {
    const news = await bot(`/api/live${Live.cursor ? `?after=${Live.cursor}` : ''}`);
    const first = !Live.cursor;
    Live.cursor = news.cursor;
    if (first) return;
    const fresh = news.bookings.filter(booking => !Live.mine.has(booking.id));
    for (const booking of fresh) { Agenda.fresh.add(Number(booking.id)); if (booking.status !== 'pending') hideSlip(booking.id); }
    // prima la conversazione, poi il foglietto che vola: e' l'ordine in cui e' successo
    if (liveMessages.on) news.messages.forEach(talkEvent);
    if (news.messages.length && APP.page === 'messaggi') void loadMessages({ quiet: true }).catch(() => {});
    if (news.changed) await refreshToday();
    fresh.forEach(bookingEvent);
  } catch { /* lo stato dei collegamenti lo dice gia' l'isola */ } finally { Live.running = false; }
}
function talkEvent(message) {
  const who = message.clientName || phoneLabel(message.chatId), fromBot = message.direction === 'out';
  if (APP.page === 'messaggi' && Chats.open?.chatId === message.chatId) return; // la sta gia' leggendo
  const text = plainText(message.body);
  if (fromBot && text.startsWith('Ti risponde l\'assistente automatico')) return; // l'informativa: non e' una notizia
  islandPush({ kind: 'talk', ms: Math.min(4200, 1300 + text.length * 22), run() {
    Island.talk = message.chatId;
    $('talkWho').textContent = fromBot ? `synk a ${who}` : who;
    $('talkText').textContent = text;
    layerOf('talk').classList.toggle('is-bot', fromBot);
    return 'talk';
  } });
}
const dayAndTime = value => `${isoDay(value) === isoDay() ? 'oggi' : FORMATS.short.format(new Date(value))} alle ${time(value)}`;
function bookingEvent(booking) {
  if (booking.status === 'pending') { askApproval(booking); return; }
  toast(`${booking.clientName}, ${dayAndTime(booking.startTime)}`, false, { fresh: true, also: () => landBooking(booking.id, booking.clientName) });
}
/** se in quel momento si vede il suo posto in agenda, il foglietto ci vola */
async function landBooking(id, name) {
  const find = () => document.querySelector(`.day .slip[data-id="${Number(id)}"]`);
  const box = APP.page === 'agenda' && find()?.getBoundingClientRect();
  if (box && box.bottom > 0 && box.top < innerHeight) {
    await wait(320);
    await flySlip(name, $('island').getBoundingClientRect(), box);
  }
  showSlip(id);
}
/** finche' non e' annunciato il posto resta vuoto. se l'annuncio tarda, si mostra comunque */
function hideSlip(id) { Agenda.landing.add(Number(id)); setTimeout(() => showSlip(id), 20000); }
function showSlip(id) {
  Agenda.landing.delete(Number(id));
  document.querySelector(`.slip[data-id="${Number(id)}"]`)?.classList.remove('is-landing');
}
/** richiesta da approvare: resta nell'isola mezzo minuto, in agenda resta gialla finche' non si risponde */
function askApproval(booking) {
  let answered;
  const hold = Promise.race([new Promise(resolve => { answered = resolve; }), wait(30000)]);
  const answer = accept => async () => { await answerRequest(await appointmentById(booking.id, isoDay(booking.startTime)), accept); answered(); };
  islandPush({ kind: 'ask', ms: 0, hold, run() {
    fill($('islandAsk'), el('h2', { text: booking.clientName }), el('p', { text: `Chiede ${dayAndTime(booking.startTime)}: ${booking.serviceNames}${booking.professionalName ? ` con ${booking.professionalName}` : ''}` }),
      el('div', { class: 'actions' }, button('Va bene', answer(true), { class: 'primary' }), button('Non posso', answer(false)), button('Dopo', answered, { class: 'quiet' })));
    return 'ask';
  } });
}

document.addEventListener('DOMContentLoaded', () => {
  void liveTick();
  setInterval(() => void liveTick(), 4000);
});
