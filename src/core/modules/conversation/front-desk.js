/**
 * conversation/front-desk: tutto cio' che si chiede a una reception e che non e' una nuova
 * prenotazione. Viene prima del flusso di prenotazione, cosi' "devo disdire" non diventa un
 * nuovo appuntamento. A meta' di una prenotazione risponde e poi riprende da dove si era.
 */
import { detectAppointmentIntent, wantsHuman, asksAddress, asksHours, asksOwnAppointments, changeTarget, forSeveralPeople } from '../../util/customer-intents.js';
import { salonProfile, callUs } from '../../../services/salon-profile.js';
import { requestHuman } from '../../../services/salon-operations.js';

export function createModule(dependencies) {
  const { __pgPool, bestServiceBySynonyms, continueBooking, _editSnapshotStateFromBooking, _fmtBookingLine, cfgClosedDay, config, fmtWeekdayDateLongIT,
    formatBusinessHours, getState, getUserActiveBookingsAll, isInCriticalStep, log, parseUnifiedDate, pending,
    phoneFromChatId, promptResumeStep, handleNumericReply, releaseSoftHoldByChat, reply, showEditMenu, startEditChooseBooking } = dependencies;
  const plain = { noFooter: true };

  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  async function openAppointments({ client, chatId, textRaw, intent }) {
    let bookings = getUserActiveBookingsAll(phoneFromChatId(chatId));
    if (!bookings.length) {
      await reply(client, chatId, 'Non trovo appuntamenti futuri con questo numero. Se hai prenotato con un altro telefono, ' +
        `${callUs()}.\n\nPer un nuovo appuntamento scrivi *prenota*.`, plain);
      return;
    }
    // "disdire quello di giovedi": se la data ne individua alcuni, si parla di quelli.
    const day = parseUnifiedDate(textRaw);
    const onDay = day ? bookings.filter(b => sameDay(new Date(b.startTime), day)) : [];
    if (onDay.length) bookings = onDay;

    try { releaseSoftHoldByChat(chatId); } catch { }
    pending.delete(chatId);
    const state = getState(chatId);
    if (bookings.length > 1) {
      await startEditChooseBooking(client, chatId, bookings, intent === 'cancel' ? 'edit_cancel_confirm' : null);
      return;
    }
    const [booking] = bookings;
    _editSnapshotStateFromBooking(state, booking);
    state.edit = { target: booking };
    state.step = intent === 'cancel' ? 'edit_cancel_confirm' : 'edit_menu';
    pending.set(chatId, state);
    // "cambia orario": si salta il menu
    const target = intent === 'move' ? changeTarget(textRaw) : null;
    if (target) { await handleNumericReply(client, chatId, target === 'time' ? '2' : '1'); return; }
    await reply(client, chatId, intent === 'cancel' ?
      `Vuoi disdire questo appuntamento?\n*${_fmtBookingLine(booking)}*\n\nRispondi *sì* o *no*.` :
      (intent === 'cannot_come' ? 'Nessun problema, sistemiamo subito.\n\n' : '') + showEditMenu(booking), plain);
  }

  function hoursAnswer(text) {
    const week = formatBusinessHours(config?.businessHours);
    const day = parseUnifiedDate(text);
    if (day) {
      const label = fmtWeekdayDateLongIT(day);
      const hours = config?.businessHours?.[day.getDay()] || config?.businessHours?.[String(day.getDay())] || [];
      if (cfgClosedDay(day) || hours.length < 2) return `${label} siamo chiusi.`;
      const spans = [];
      for (let i = 0; i + 1 < hours.length; i += 2) spans.push(`${hours[i]}-${hours[i + 1]}`);
      return `${label} siamo aperti ${spans.join(' e ')}.`;
    }
    return week ? `I nostri orari:\n${week}` : `Per gli orari ${callUs()}.`;
  }

  return async function routeFrontDesk({ client, chatId, textRaw, state, tools, __isReenter }) {
    if (__isReenter || typeof textRaw !== 'string' || !textRaw.trim()) return false;
    const step = String(state?.step || 'collect');
    if (step.startsWith('edit_')) return false;
    const inFlow = step !== 'collect' && step !== 'start';

    if (wantsHuman(textRaw)) {
      let notified = false;
      try { await requestHuman(__pgPool, chatId); notified = true; }
      catch (error) { log('warn', 'human_request_failed', { code: error?.code || 'unknown' }); }
      try { releaseSoftHoldByChat(chatId); } catch { }
      pending.delete(chatId);
      await reply(client, chatId, notified ?
        `Certo. Ho avvisato: ti risponde una persona qui appena può.${salonProfile().phone ? ` Se è urgente, ${callUs()}.` : ''}` :
        `Per parlare con una persona, ${callUs()}.`, plain);
      return true;
    }

    const intent = detectAppointmentIntent(textRaw, { inFlow });
    if (intent) { await openAppointments({ client, chatId, textRaw, intent }); return true; }

    if (!inFlow && asksOwnAppointments(textRaw)) {
      const mine = getUserActiveBookingsAll(phoneFromChatId(chatId));
      await reply(client, chatId, mine.length ?
        `${mine.length > 1 ? 'I tuoi appuntamenti' : 'Il tuo appuntamento'}:\n${mine.map(b => `• ${_fmtBookingLine(b)}${/pending/i.test(String(b.status)) ? ' (da confermare)' : ''}`).join('\n')}\n\nPer spostare o disdire scrivimi pure.` :
        'Non trovo appuntamenti futuri con questo numero. Per prenotare scrivi *prenota*.', plain);
      return true;
    }
    if (!inFlow && forSeveralPeople(textRaw)) {
      await reply(client, chatId, 'Prendo gli appuntamenti uno alla volta: cominciamo dal primo, poi scrivi di nuovo *prenota* per l’altra persona.', plain);
    }

    const answer = asksAddress(textRaw) ?
      (salonProfile().address ? `Ci trovi in ${salonProfile().address}.` : `Per l'indirizzo ${callUs()}.`) :
      asksHours(textRaw, { inFlow }) ? hoursAnswer(textRaw) : null;
    if (!answer) return false;
    await reply(client, chatId, answer, plain);
    // "siete aperti sabato? vorrei un taglio": si risponde e si comincia la prenotazione
    const service = !inFlow && /\b(?:vorrei|voglio|volevo|prenot\w*|appunt\w*|fissare|mi serve)\b/i.test(textRaw) && bestServiceBySynonyms(textRaw);
    if (service) {
      const day = parseUnifiedDate(textRaw);
      Object.assign(state.collected, { service, when: day && !cfgClosedDay(day) ? day : null, time: null, options: null });
      await continueBooking(client, chatId, state, tools);
    }
    if (inFlow && isInCriticalStep(step)) await promptResumeStep(client, chatId, state);
    return true;
  };
}
