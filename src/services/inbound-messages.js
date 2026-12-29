/**
 * Percorso di un messaggio WhatsApp in arrivo, prima della conversazione:
 * privacy, cancellazione dati, chat in mano al salone, agenda sospesa.
 * Le risposte su appuntamenti e prenotazioni restano in core/modules/conversation.
 */
import { count } from '../observability/metrics.js';
import { log } from '../core/util/logger.js';
import { pinRelativeDays } from '../core/util/date-parser.js';
import { deleteChatData, isChatPaused } from './salon-operations.js';
import { isCalendarPaused } from './calendar-maintenance.js';
import { callUs } from './salon-profile.js';
import { takeWaitlistOffer } from './waitlist/waitlist.js';

const PRIVACY = /^\s*(?:privacy|informativa)\s*$/i;
const ERASE = /^\s*(?:cancella|elimina)\s+(?:i\s+)?(?:miei\s+)?dati\s*$|^\s*delete\s+my\s+data\s*$/i;
const YES = /^\s*(?:s[iì]+|ok(?:ay)?|va\s+bene|lo\s+(?:voglio|prendo)|certo|confermo)[\s!.,]*(?:grazie)?[\s!.]*$/i;
const RESET = /^\s*(?:reset|ricomincia)\s*$/i;

export function createInboundHandler({ db, client, core, multiBooking, status = {} }) {
  const { handleMessage, resetState, safeSend, getPrivacyText } = core;
  const send = (to, message) => safeSend(client, to, message);

  return async function handleInbound(message) {
    if (!message || message.isGroupMsg || message.fromMe) return;
    count('whatsapp_messages_received');
    const chatId = message.from;
    const text = (message.body || message.caption || '').trim();
    if (!text) return;
    try {
      // Prima di tutto si registra: il salone deve poter leggere anche cio' che il bot non gestisce
      if (!ERASE.test(text)) await core.appendUserMessage(chatId, text);
      if (PRIVACY.test(text)) { await send(chatId, getPrivacyText(chatId)); return; }
      if (ERASE.test(text)) {
        resetState(chatId);
        multiBooking?.cancel(chatId);
        try {
          await send(chatId, 'Cancello la nostra conversazione dal nostro computer. Gli appuntamenti già presi restano validi: ' +
            `per quelli e per ogni altra richiesta sui tuoi dati ${callUs()}.`);
        } finally { await deleteChatData(db, chatId); }
        return;
      }
      // Chat in mano a una persona: il bot tace del tutto, anche su "annulla".
      if (await isChatPaused(db, chatId)) { count('operator_handoff_skipped'); return; }
      if (RESET.test(text)) {
        resetState(chatId);
        multiBooking?.cancel(chatId);
        await send(chatId, 'Ricominciamo. Cosa ti serve?');
        return;
      }
      if (isCalendarPaused()) {
        await send(chatId, `Le prenotazioni automatiche sono sospese per un controllo dell'agenda. Per favore ${callUs()}.`);
        return;
      }
      // "sì" a un posto liberato: diventa una normale richiesta di prenotazione, con tutti i suoi controlli
      const idle = (core.getState(chatId)?.step || 'collect') === 'collect';
      const offered = idle && YES.test(text) ? await takeWaitlistOffer(db, chatId) : null;
      if (offered) { await handleMessage(client, chatId, offered); return; }
      const request = pinRelativeDays(text, message.at);
      if (multiBooking && await multiBooking.handle(chatId, request)) { count('whatsapp_multi_booking_messages'); return; }
      await handleMessage(client, chatId, request);
      count('whatsapp_messages_processed');
    } catch (error) {
      count('whatsapp_messages_failed');
      status.lastError = error?.message || 'message_failed';
      log('error', 'Gestione messaggio fallita', { code: error?.code || 'unknown' });
      try { await send(chatId, `Ho avuto un problema tecnico. Riprova tra poco oppure ${callUs()}.`); } catch { }
      throw error;
    }
  };
}
