/**
 * conversation/next-step: guarda cosa manca alla prenotazione e lo chiede, sempre nello stesso
 * ordine: trattamento, giorno, ora. Il nome e il riepilogo arrivano dopo, in handle-message.
 * E' l'unico posto che decide la domanda successiva.
 */
export function createModule(dependencies) {
  const { atNoon, buildAvailabilityCompactMessage, buildServicesMessageForPro, cfgClosedDay, cfgServiceDuration, cfgServiceItem,
    compareHHMM, ensureContext, ensureUI, fetchSlots, filterOutPastTimesForToday, filterSlotsByDaypart, fmtWeekdayDateLongIT,
    getDurForPro, nextOpenDay, normalizeSlotsDetail, pending, proEmailByName, reply, scheduleReenter, validateDateInRange } = dependencies;
  const plain = { noFooter: true };
  const DAY_EXAMPLES = '(es. "domani", "venerdì", "23 ottobre")';
  const PARTS = { mattin: 'mattina', pomerigg: 'pomeriggio', ser: 'sera' };
  const dayLabel = day => fmtWeekdayDateLongIT(day, { capitalizeWeekday: false });
  const sentence = text => text.charAt(0).toUpperCase() + text.slice(1);

  /** "Piega, mercoledi 30 dicembre alle 10:00": quello che si sa gia', o stringa vuota. */
  function bookingRecap(col = {}) {
    const time = col.time || col._preferredTime;
    const when = [col.when && dayLabel(new Date(col.when)), time && `alle ${time}`].filter(Boolean).join(' ');
    return [col.service && (cfgServiceItem(col.service)?.label || col.service), when].filter(Boolean).join(', ');
  }

  async function askService(client, chatId, state) {
    const col = state.collected;
    const pro = col.professionalAny ? null : col.professionalEmail || proEmailByName(col.professionalName) || null;
    const { available, msg } = buildServicesMessageForPro(pro);
    Object.assign(col, { serviceOptions: available, svcOptions: available });
    ensureUI(state);
    state.ui.lastServiceList = available;
    state.step = 'choose_service';
    pending.set(chatId, state);
    const recap = bookingRecap(col);
    await reply(client, chatId, `${recap ? `${sentence(recap)}, va bene.\n\n` : ''}${msg}`, plain);
    return '';
  }

  async function askDay(client, chatId, state, lead) {
    const col = state.collected;
    Object.assign(col, { when: null, options: null });
    state.step = 'choose_day';
    pending.set(chatId, state);
    await reply(client, chatId, `${lead} Che giorno preferisci? ${DAY_EXAMPLES}`, plain);
    return '';
  }

  async function freeSlots(col) {
    const professional = col.professionalAny ? null : col.professionalEmail || col.professionalName || null;
    const duration = getDurForPro?.(col.service, professional) || cfgServiceDuration(col.service) || 30;
    const slots = normalizeSlotsDetail(await fetchSlots({ service: col.service, day: atNoon(col.when), duration, professional, wantDetail: true })) || [];
    const ahead = new Set(filterOutPastTimesForToday(col.when, slots.map(slot => slot.time)));
    return slots.filter(slot => ahead.has(slot.time)).sort((a, b) => compareHHMM(a.time, b.time));
  }

  /** Chi e' stato assegnato in automatico non vincola un nuovo giorno o un nuovo orario. */
  function releaseAutomaticPro(col) {
    if (col.professionalAny !== false) Object.assign(col, { professionalAny: true, professionalEmail: null, professionalName: null });
    col.proOptions = null;
  }

  async function continueBooking(client, chatId, state, tools = {}, { lead = '' } = {}) {
    const col = state.collected || (state.collected = {});
    ensureContext(state);
    if (!col.professionalEmail && !col.professionalName) col.professionalAny = true;
    releaseAutomaticPro(col);
    if (col.when && Number.isNaN(new Date(col.when).getTime())) col.when = null;
    if (!col.service) return askService(client, chatId, state);

    const label = cfgServiceItem(col.service)?.label || col.service;
    if (!col.when) {
      if (state.context.asap) { // "il prima possibile": lo step del giorno cerca il primo posto libero
        state.context.asap = false;
        state.step = 'choose_day';
        pending.set(chatId, state);
        scheduleReenter(client, chatId, 'il prima possibile', tools);
        return '';
      }
      return askDay(client, chatId, state, lead || `*${label}*, perfetto.`);
    }

    // Giorno chiuso o troppo lontano: dirlo prima di cercare orari
    const day = atNoon(new Date(col.when));
    col.when = day;
    if (!validateDateInRange(day, 120)) {
      return askDay(client, chatId, state, `Per ora prendo appuntamenti fino a quattro mesi da oggi, ${dayLabel(day)} è troppo lontano.`);
    }
    if (cfgClosedDay(day)) {
      const next = nextOpenDay(day);
      return askDay(client, chatId, state, `${sentence(dayLabel(day))} siamo chiusi.${next ? ` Il primo giorno utile è ${dayLabel(next)}.` : ''}`);
    }

    const slots = await freeSlots(col);
    const wanted = col.time || col._preferredTime || null;
    col.time = null;
    if (!slots.length) {
      return askDay(client, chatId, state, `${sentence(dayLabel(day))} non ho più orari liberi${wanted ? '' : ` per ${label}`}.`);
    }
    col._preferredTime = null;
    col.options = slots;
    state.step = 'pick_time';
    const part = PARTS[state.context.partHint] || null;
    const inPart = part ? filterSlotsByDaypart(slots, part) : [];
    Object.assign(state.context, { partHint: null, availOffset: 0, availFilterPart: inPart.length ? part : null });
    pending.set(chatId, state);

    // Orario gia' detto: se e' libero si va avanti, altrimenti si dice subito.
    if (wanted && slots.some(slot => slot.time === wanted)) {
      scheduleReenter(client, chatId, `ok ${wanted}`, tools);
      return '';
    }
    const intro = lead ? `${lead}\n\n` : wanted ? `Alle ${wanted} non c'è posto.\n\n` : part && !inPart.length ? `Di ${part} non c'è posto.\n\n` : '';
    await reply(client, chatId, intro + buildAvailabilityCompactMessage(day, inPart.length ? inPart : slots, {}), plain);
    return '';
  }

  return { continueBooking, bookingRecap, releaseAutomaticPro };
}
