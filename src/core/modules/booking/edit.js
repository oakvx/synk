/**
 * booking/edit: extracted from the booking orchestrator.
 * Dependencies are supplied by the compatibility facade (src/core/util.js).
 * Keep domain logic here; new callers should import from the facade until the
 * migration to explicit services is complete.
 */
export function createModule(dependencies, shared) {
  const {
    __dbAllPros,
    cancelEventSafe,
    cfgServiceDuration,
    cfgServicePriceText,
    cfgServiceProfessionals,
    compareHHMM,
    fetchSlots,
    fmtDate,
    fmtWeekdayDateShortIT,
    formatDateWithWeekdayIT,
    getServiceDurationForPro,
    getState,
    getUserActiveBookingsAll,
    isSlotFreeOnCalendar,
    log,
    makeEvent,
    normalizeSlotsDetail,
    parseUnifiedDate,
    pending,
    phoneFromChatId,
    proNameByEmail,
    releaseSoftHoldByChat,
    reply,
    toISOStringLocal,
    updateBookingByComposite,
    updateBookingByEventId,
    updateEventSafe,
  } = dependencies;

/** Stesse regole della prenotazione, a mezzanotte come si aspetta il flusso di modifica. */
function _editParseNewDate(raw) {
  const day = parseUnifiedDate(raw);
  if (!day) return null;
  day.setHours(0, 0, 0, 0);
  return day;
}

async function startEditDate(client, chatId) {
  const phone = phoneFromChatId(chatId);
  const bookings = getUserActiveBookingsAll(phone);

  if (!bookings.length) {
    return reply(
      client,
      chatId,
      " Non ho trovato prenotazioni future col tuo numero."
    );
  }

  const openDateForBooking = async (booking) => {
    const s = pending.get(chatId) || getState(chatId);
    _editSnapshotStateFromBooking(s, booking);
    s.step = "edit_reschedule_date";
    s.edit = {
      target: booking
    };
    s.collected = s.collected || {};
    pending.set(chatId, s);

    const line = _fmtBookingLine ?
      _fmtBookingLine(booking) :
      `${fmtDate(booking.startTime || booking.day || new Date())} - ${booking.service || ""
      }`;

    return reply(
      client,
      chatId,
      `Vuoi cambiare la data di:\n${line}\n\nDimmi la nuova data (GG/MM, "oggi" o "domani").`
    );
  };

  if (bookings.length === 1) {
    return openDateForBooking(bookings[0]);
  }

  // Più prenotazioni: scelgo quale, poi passo a edit_reschedule_date
  return startEditChooseBooking(
    client,
    chatId,
    bookings,
    "edit_reschedule_date"
  );
}

function _editDuration(booking) {
  if (!booking) return 30;

  // Piu' trattamenti insieme: vale il blocco intero gia' prenotato.
  if (Number(booking.serviceCount) > 1 && Number(booking.durationMin) > 0) return Number(booking.durationMin);

  const svc = booking.service || booking.serviceName;
  const proEmail = booking.professionalEmail;

  // Se abbiamo servizio e professionista, usa durata specifica
  if (svc && proEmail) {
    return getServiceDurationForPro(svc, proEmail);
  }

  // Fallback: durata dal booking o da config
  return (
    Number(booking.durationMin) ||
    cfgServiceDuration(svc) ||
    30
  );
}

function _editListProNamesForService(serviceName) {
  const prosSpec = cfgServiceProfessionals(serviceName) || [];
  const names = prosSpec.map((p) => p.name).filter(Boolean);
  if (names.length) return names;
  // Tutti i pro dal DB, non da config.professionals
  return __dbAllPros().map((p) => p.name).filter(Boolean);
}

function _editDayFromBooking(booking) {
  const d = new Date(booking.startTime);
  d.setHours(12, 0, 0, 0);
  return d;
}

function _editSnapshotStateFromBooking(state, booking) {
  if (!state || !booking) return;
  const col = state.collected || (state.collected = {});

  // servizio
  if (!col.service) {
    col.service = booking.service || col.service || null;
  }

  // nome cliente
  if (booking.customerName && !col.customerName) {
    col.customerName = booking.customerName;
  }

  // professionista
  const proEmail = booking.professionalEmail || null;
  const proName =
    booking.professionalName ||
    (proEmail && typeof proNameByEmail === "function" ?
      proNameByEmail(proEmail) :
      null);

  if (proEmail) col.professionalEmail = proEmail;
  if (proName) col.professionalName = proName;

  if (!proEmail && !proName) {
    // nessuna preferenza esplicita: se non è già impostato, considero "qualunque"
    if (typeof col.professionalAny !== "boolean") {
      col.professionalAny = true;
    }
  } else {
    col.professionalAny = false;
  }

  // data + orario
  if (booking.startTime && !col.when) {
    const d = new Date(booking.startTime);
    if (!Number.isNaN(d.getTime())) {
      const day = new Date(d);
      day.setHours(12, 0, 0, 0);
      col.when = day;
      const hh = String(d.getHours()).padStart(2, "0");
      const mm = String(d.getMinutes()).padStart(2, "0");
      col.time = `${hh}:${mm}`;
    }
  }
}

function _editFormatTimeList(times) {
  return (times || []).map((t) => `- ${t}`).join("\n");
}

function renderSlotsList(slots = []) {
  const safeProName = (p) => {
    const nm = String(p?.name || "").trim();
    const em = String(p?.email || "").trim();

    // se ho email, uso proNameByEmail (che ora non restituisce mai email come display)
    if (em) return proNameByEmail(em);

    // se il "name" è in realtà una mail, derivane un nome
    if (nm && nm.includes("@")) return proNameByEmail(nm);

    return nm || "";
  };

  return (slots || [])
    .map((slot) => {
      if (typeof slot === "string") return `${slot}`;
      const time = slot?.time || slot?.hhmm || "";

      const prosArr = Array.isArray(slot?.pros) ? slot.pros : [];
      const names = prosArr.map(safeProName).filter(Boolean);

      const fallbackOne =
        slot?.professionalName ? safeProName({
          name: slot.professionalName
        }) : "";

      const prosNames = names.length ?
        ` (${names.join(", ")})` :
        (fallbackOne ? ` (${fallbackOne})` : "");

      return `${time}${prosNames}`.trim();
    })
    .join("\n");
}

function _toISO(dateLike) {
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  return typeof toISOStringLocal === "function" ?
    toISOStringLocal(d) :
    d.toISOString();
}

function _editComputeNewNotes(oldNotes, newName) {
  const base = String(oldNotes || "").trim();
  if (!newName) return base || "";
  const line = `Nome: ${newName}`;
  if (!base) return line;
  if (/^Nome:\s*.*$/im.test(base)) {
    return base.replace(/^Nome:\s*.*$/im, line).trim();
  }
  return (base + "\n" + line).trim();
}

async function _editApplyUpdate({
  booking,
  newStartISO = null,
  newProEmail = null,
  newName = null,
  forceRecreate = false, // true = cancella vecchio evento e ne crea uno nuovo
}) {
  if (!booking?.eventId) return false;

  const prev = {
    startTime: booking.startTime,
    professionalEmail: booking.professionalEmail || null,
    professionalName: booking.professionalName || null,
    customerName: booking.customerName || null,
  };

  const nextStartISO = newStartISO || booking.startTime;
  const nextProEmail = newProEmail ?? booking.professionalEmail;

  const nextNotes =
    typeof booking.notes !== "undefined" || newName ?
      _editComputeNewNotes(booking.notes, newName) :
      booking.notes;

  const nextDuration = _editDuration(booking);
  const nextProName =
    (nextProEmail &&
      typeof proNameByEmail === "function" &&
      proNameByEmail(nextProEmail)) ||
    booking.professionalName ||
    null;
  const nextClientName = newName || booking.customerName || null;

  const patch = {};
  if (newStartISO) patch.startTime = nextStartISO;
  if (newProEmail) {
    patch.professionalEmail = newProEmail;
    patch.professionalName = nextProName;
  }
  if (newName) patch.customerName = newName;
  if (typeof nextNotes !== "undefined") patch.notes = nextNotes;

  // La fine la calcola PostgreSQL dalla durata, nella stessa transazione.
  if (newStartISO || newProEmail) patch.durationMin = nextDuration;

  const calendarId = booking.calendarId || process.env.CALENDAR_ID;
  const targetCalendarId = newProEmail && calendarId === booking.professionalEmail ? newProEmail : calendarId;
  if (targetCalendarId !== calendarId) patch.calendarId = targetCalendarId;

  // Never delete the old Calendar event before the replacement and database
  // commit have succeeded: that ordering could silently lose an appointment.
  // Google Calendar supports updating start, operator and customer name in place.
  // Preserve the existing ID even for legacy forceRecreate callers.
  if (forceRecreate) {
    log('info', 'calendar_in_place_edit', { requestedRecreate: true });
  }

  // --- CASO 2: cambio pro/nome (e/o start se updateEventSafe lo supporta) -> patch sullo stesso eventId ---
  if (newStartISO || newProEmail) {
    const pro = __dbAllPros().find((p) => String(p.email).toLowerCase() === String(nextProEmail).toLowerCase());
    const end = Date.parse(nextStartISO) + nextDuration * 60_000;
    if (!pro?.professional_id || !(await isSlotFreeOnCalendar({ professionalId: Number(pro.professional_id),
      appointmentId: booking.appointmentId || null, start: nextStartISO, end }))) return false;
  }

  const ok = await updateEventSafe({
    eventId: booking.eventId,
    calendarId,
    moveToCalendarId: targetCalendarId,
    serviceName: booking.serviceLabel || booking.service,
    professionalEmail: nextProEmail,
    professionalName: nextProName,
    clientPhone: booking.clientPhone,
    clientName: nextClientName,
    startTime: nextStartISO,
    durationMin: nextDuration,
    price: booking.price || null,
    serviceDetails: nextNotes,
    allergic: booking.allergic ?? null,
    reminders: booking.reminders || [{
      method: "popup",
      minutes: 1440
    }],
  });

  if (!ok) {
    try {
      log("warn", "[EDIT] updateEventSafe failed", {
        eventId: booking.eventId,
        startTime: nextStartISO,
        professionalEmail: nextProEmail || booking.professionalEmail,
      });
    } catch (err) {
      log("warn", "[CATCH] Errore ignorato", {
        error: String(err)
      }); //  FIX Bug #17
    }
    return false;
  }

  const saved =
    (await updateBookingByEventId(booking.eventId, patch)) ||
    (await updateBookingByComposite({
      clientPhone: booking.clientPhone,
      startTime: prev.startTime
    },
      patch
    ));

  if (!saved) {
    // Provider accepted an update but DB did not. Attempt to restore Calendar
    // to the last persisted booking. A failed compensation needs manual review.
    const reverted = await updateEventSafe({
      eventId: booking.eventId,
      calendarId: targetCalendarId,
      moveToCalendarId: calendarId,
      serviceName: booking.serviceLabel || booking.service,
      professionalEmail: booking.professionalEmail,
      professionalName: booking.professionalName,
      clientPhone: booking.clientPhone,
      clientName: booking.customerName,
      startTime: booking.startTime,
      durationMin: nextDuration,
      price: booking.price || null,
      serviceDetails: booking.notes || null,
      allergic: booking.allergic ?? null,
      reminders: booking.reminders || [{ method: 'popup', minutes: 1440 }],
    });
    log(reverted ? 'warn' : 'error', reverted ? 'booking_edit_compensated' : 'booking_edit_needs_attention',
      { code: reverted ? 'database_write_failed' : 'calendar_rollback_failed' });
    return false;
  }

  try {
    const after = {
      startTime: patch.startTime || prev.startTime,
      professionalEmail: patch.professionalEmail || prev.professionalEmail,
      professionalName: patch.professionalName || prev.professionalName,
      customerName: patch.customerName || prev.customerName,
    };
    log("info", "[EDIT] booking updated", {
      eventId: booking.eventId,
      before: prev,
      after,
    });
  } catch (err) {
    log("warn", "[CATCH] Errore ignorato", {
      error: String(err)
    }); //  FIX Bug #17
  }

  return true;
}

async function startEditTime(client, chatId) {
  const phone = phoneFromChatId(chatId);
  const bookings = getUserActiveBookingsAll(phone);
  if (!bookings.length) {
    return reply(
      client,
      chatId,
      " Non ho trovato prenotazioni future col tuo numero."
    );
  }

  const openTimeForBooking = async (booking) => {
    const s = pending.get(chatId) || getState(chatId);
    _editSnapshotStateFromBooking(s, booking); // << mente locale
    const day = _editDayFromBooking(booking);
    const duration = _editDuration(booking);
    const pro = booking.professionalEmail || null;

    try {
      releaseSoftHoldByChat(chatId);
    } catch (err) {
      log("warn", "[CATCH] Errore ignorato", {
        error: String(err)
      }); //  FIX Bug #17
    }

    const slots = normalizeSlotsDetail(
      await fetchSlots({
        service: booking.service,
        day,
        duration,
        professional: pro,
        wantDetail: true,
        ignoreBooking: booking,
      })
    );

    if (!slots.length) {
      const dateStr = typeof formatDateWithWeekdayIT === "function" ?
        formatDateWithWeekdayIT(day) :
        (typeof fmtDate === "function" ? fmtDate(day) : day.toLocaleDateString());
      return reply(
        client,
        chatId,
        `Non vedo orari liberi per ${dateStr} con il professionista attuale. Puoi cambiare data o professionista dal menu di modifica.`
      );
    }

    s.step = "edit_reschedule_time";
    s.edit = {
      target: booking,
      day
    };
    s.collected = s.collected || {};
    s.collected.options = slots;
    pending.set(chatId, s);

    // PATCH: rimosso elenco numerato degli orari, l'utente sceglie l'orario direttamente
    const dateStr = typeof formatDateWithWeekdayIT === "function" ?
      formatDateWithWeekdayIT(day) :
      (typeof fmtDate === "function" ? fmtDate(day) : day.toLocaleDateString());
    const lines = renderSlotsList(slots);
    return reply(
      client,
      chatId,
      `Orari disponibili per ${dateStr}:\n${lines}\n\nScrivi l'orario desiderato (es. "14:30") o tocca l'orario mostrato.`
    );
  };

  if (bookings.length === 1) {
    return openTimeForBooking(bookings[0]);
  }

  // Più prenotazioni: scelgo quale, poi passo a edit_reschedule_time con quel booking
  return startEditChooseBooking(
    client,
    chatId,
    bookings,
    "edit_reschedule_time"
  );
}

async function startEditProfessional(client, chatId) {
  const phone = phoneFromChatId(chatId);
  const bookings = getUserActiveBookingsAll(phone);
  if (!bookings.length)
    return reply(
      client,
      chatId,
      " Non ho trovato prenotazioni future col tuo numero."
    );

  if (bookings.length === 1) {
    const booking = bookings[0];
    const pros = (cfgServiceProfessionals(booking.service) || []).filter(
      (x) => x && x.name
    );
    if (!pros.length)
      return reply(
        client,
        chatId,
        "Non ho professionisti associati a questo servizio."
      );
    const s = pending.get(chatId) || getState(chatId);
    _editSnapshotStateFromBooking(s, booking); // << mente locale
    s.step = "edit_pick_professional";
    s.edit = {
      target: booking,
      proOptions: pros
    };
    pending.set(chatId, s);

    const list =
      "0) Indietro (tieni quello attuale)\n" +
      pros.map((p, i) => `${i + 1}) ${p.name}`).join("\n");
    return reply(
      client,
      chatId,
      `Scegli il professionista:\n${list}\n(0-${pros.length})`
    );
  }

  return startEditChooseBooking(
    client,
    chatId,
    bookings,
    "edit_pick_professional"
  );
}

async function startEditName(client, chatId) {
  const phone = phoneFromChatId(chatId);
  const bookings = getUserActiveBookingsAll(phone);
  if (!bookings.length)
    return reply(
      client,
      chatId,
      " Non ho trovato prenotazioni future col tuo numero."
    );

  if (bookings.length === 1) {
    const booking = bookings[0];
    const s = pending.get(chatId) || getState(chatId);
    _editSnapshotStateFromBooking(s, booking); // << mente locale
    s.step = "edit_change_name";
    s.edit = {
      target: booking
    };
    pending.set(chatId, s);

    return reply(
      client,
      chatId,
      "Scrivi il nuovo nome e cognome per la prenotazione."
    );
  }

  return startEditChooseBooking(client, chatId, bookings, "edit_change_name");
}

function _fmtBookingLine(booking) {
  if (!booking) return "";

  const whenRaw =
    booking.startTime || booking.start || booking.date || booking.datetime || booking.day || null;

  const when = whenRaw ? new Date(whenRaw) : new Date();
  const ok = Number.isFinite(when.getTime());

  const dayLabel = ok ? fmtWeekdayDateShortIT(when) : "data da definire";
  const hh = ok ? String(when.getHours()).padStart(2, "0") : "--";
  const mi = ok ? String(when.getMinutes()).padStart(2, "0") : "--";

  const service = booking.serviceLabel || booking.service || booking.serviceName || "Trattamento";
  const pro = booking.professionalName || proNameByEmail(booking.professionalEmail) || "";
  const proTxt = pro ? ` con ${pro}` : "";

  const customer =
    (booking.customerName || booking.clientName || "").toString().trim();
  const customerTxt = customer ? ` (per ${customer})` : "";

  return `${dayLabel} alle ${hh}:${mi} - ${service}${proTxt}${customerTxt}`.trim();
}

function showEditMenu(booking) {
  const line = _fmtBookingLine(booking);

  return `Il tuo appuntamento:
*${line}*

Cosa vuoi fare?
1) Cambia giorno
2) Cambia orario
3) Cambia professionista
4) Cambia nome
5) Scegli un altro appuntamento
0) Disdici
6) Esci

Rispondi con un numero.`;
}

function renderEditBookingList(bookings) {
  const arr = Array.isArray(bookings) ? bookings : [];
  return arr
    .map((b, i) => {
      const line =
        typeof _fmtBookingLine === "function" ?
          _fmtBookingLine(b) :
          String(b?.service || b?.serviceName || "Prenotazione");
      return `*${i + 1})* ${line}`;
    })
    .join("\n");
}

async function startEditChooseBooking(
  client,
  chatId,
  bookings,
  nextStep = null
) {
  const s = pending.get(chatId) || getState(chatId);
  s.step = "edit_pick_booking";
  s.edit = {
    list: bookings,
    nextStep: nextStep || null
  };
  pending.set(chatId, s);

  const list = renderEditBookingList(bookings);
  const len = Array.isArray(bookings) ? bookings.length : 0;

  if (!len) {
    pending.delete(chatId);
    return reply(client, chatId, "Non ho trovato prenotazioni da modificare.");
  }

  return reply(
    client,
    chatId,
    `Quale appuntamento vuoi ${nextStep === 'edit_cancel_confirm' ? 'disdire' : 'modificare'}?\n\n${list}\n\nRispondi con il numero, il trattamento o la data.`
  );
}

  return { _editParseNewDate, startEditDate, _editDuration, _editListProNamesForService, _editDayFromBooking, _editSnapshotStateFromBooking, _editFormatTimeList, renderSlotsList, _toISO, _editComputeNewNotes, _editApplyUpdate, startEditTime, startEditProfessional, startEditName, _fmtBookingLine, showEditMenu, renderEditBookingList, startEditChooseBooking };
}
