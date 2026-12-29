'use strict';
/* messaggi: chi chiede di una persona sta in cima. rispondere da qui mette in pausa il bot per quella chat */

const Chats = { rows: [], open: null };
const chatName = chat => chat.clientName || phoneLabel(chat.chatId);
/** whatsapp segna il grassetto con gli asterischi */
const plainText = text => String(text || '').replace(/\*([^*\n]+)\*/g, '$1');
const richText = text => String(text || '').split(/\*([^*\n]+)\*/g).map((part, index) => (index % 2 ? el('strong', { text: part }) : part));
/** "14:05" se e' di oggi, altrimenti "mar 29 dic" */
const when = value => (!value ? '' : isoDay(value) === isoDay() ? time(value) : FORMATS.short.format(new Date(value)));

async function loadMessages({ quiet = false } = {}) {
  const { chats } = await bot('/api/chats');
  Chats.rows = chats;
  // #messaggi/393331234567 apre quella chat anche se non ha mai scritto
  const wanted = location.hash.match(/^#messaggi\/(\d{5,20})$/)?.[1];
  if (wanted && Chats.open?.chatId !== `${wanted}@c.us`) {
    Chats.open = chats.find(chat => chat.chatId === `${wanted}@c.us`) || { chatId: `${wanted}@c.us`, paused: false };
    quiet = false;
  }
  renderChatList();
  if (Chats.open) await loadChat({ quiet });
}
function renderChatList() {
  fill($('chatList'), ...Chats.rows.map(chat => el('button', {
    type: 'button', class: 'row', 'aria-pressed': String(chat.chatId === Chats.open?.chatId),
    on: { click: () => { Chats.open = chat; history.replaceState(null, '', '#messaggi'); renderChatList(); void act(null, () => loadChat()); } },
  }, el('strong', { text: chatName(chat) }), el('time', { text: when(chat.lastActiveAt) }),
  el('small', { text: plainText(chat.preview) || 'Nessun messaggio' }), chat.wantsHuman ? el('b', { class: 'tag is-bad', text: 'Chiede di te' }) : chat.paused ? el('b', { class: 'tag', text: 'Rispondi tu' }) : null)),
  ...(Chats.rows.length ? [] : [empty('Qui arrivano le conversazioni WhatsApp.')]));
}

/** disegna la chat aperta. in un aggiornamento silenzioso non tocca quello che si sta scrivendo */
async function loadChat({ quiet = false } = {}) {
  const chat = Chats.rows.find(row => row.chatId === Chats.open.chatId) || Chats.open;
  Chats.open = chat;
  const { messages } = await bot(`/api/messages?chatId=${encodeURIComponent(chat.chatId)}`);
  if (Chats.open.chatId !== chat.chatId) return;
  const bubbles = messages.map(message => el('div', { class: `bubble ${message.direction === 'out' ? 'is-out' : 'is-in'}` },
    el('p', {}, richText(message.body)), el('time', { text: `${isoDay(message.at) === isoDay() ? '' : `${FORMATS.short.format(new Date(message.at))}, `}${time(message.at)}` })));
  const state = chat.paused ? 'Rispondi tu: il bot tace in questa chat per 24 ore dall’ultima volta.' : 'Risponde il bot. Se scrivi tu, si ferma.';
  if (!quiet || !$('chatText')) {
    const text = el('textarea', { id: 'chatText', rows: 2, maxLength: 4000, required: true, placeholder: 'Scrivi un messaggio' });
    const send = el('button', { id: 'chatSend', type: 'submit', class: 'primary', text: 'Invia' });
    const form = el('form', { id: 'chatForm', class: 'composer' }, el('label', {}, el('span', { class: 'visually-hidden', text: 'Messaggio' }), text), send);
    form.addEventListener('submit', event => { event.preventDefault(); void act(send, () => sendMessage(Chats.open, text)); });
    fill($('chatPanel'), 
      el('div', { class: 'paper-head' }, el('div', {}, el('h2', { text: chatName(chat) }), el('p', { class: 'note', id: 'chatState' })), el('div', { class: 'actions', id: 'chatActions' })),
      el('div', { id: 'chatMessages', class: 'bubbles' }), form);
  }
  $('chatState').textContent = state;
  fill($('chatActions'), 
    button(chat.paused ? 'Riattiva il bot' : 'Rispondo io', async () => {
      await bot('/api/handoff', { method: 'POST', body: { chatId: chat.chatId, paused: !chat.paused } });
      Chats.open = { ...chat, paused: !chat.paused, wantsHuman: false };
      await Promise.all([loadMessages({ quiet: true }), loadStatus()]);
    }),
    button('Elimina', () => confirmSheet('Eliminare la conversazione?', 'I messaggi spariscono da questo computer. Restano su WhatsApp e restano gli appuntamenti. Fallo quando un cliente chiede di cancellare i suoi dati.', 'Elimina conversazione', async () => {
      await bot('/api/chats/delete', { method: 'POST', body: { chatId: chat.chatId } });
      Chats.open = null;
      fill($('chatPanel'), empty('Conversazione eliminata.'));
      await loadMessages();
    }), { class: 'quiet' }));
  const list = $('chatMessages');
  const atBottom = !quiet || list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  fill(list, ...(bubbles.length ? bubbles : [empty('Nessun messaggio con questo numero.')]));
  if (atBottom) list.scrollTop = list.scrollHeight;
}
async function sendMessage(chat, text) {
  const result = await bot('/api/send', { method: 'POST', body: { to: chat.chatId, message: text.value, handoff: true } });
  text.value = '';
  if (!result.recorded) toast('Messaggio inviato, ma non l’ho potuto salvare qui. Non rimandarlo.', true);
  Chats.open = { ...chat, paused: true };
  await loadMessages({ quiet: true });
}

PAGES.messaggi = { load: loadMessages, refreshEvery: 10000 };
