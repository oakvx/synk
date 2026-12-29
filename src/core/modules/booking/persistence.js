/**
 * booking/persistence: extracted from the booking orchestrator.
 * Dependencies are supplied by the compatibility facade (src/core/util.js).
 * Keep domain logic here; new callers should import from the facade until the
 * migration to explicit services is complete.
 */
export function createModule(dependencies, shared) {
  const {
    __MAX_RETRY_ITEMS,
    __initBookingsCacheFromPg,
    __loadIdMaps,
    __pgPool,
    __pgQuery,
    __pgWriteQueue,
    bulkUpsertBookingsNormPg,
    getBusyIntervalsForDay,
    isRetryableBookingDbError,
    log,
    now,
    listBookingsNormPg,
    patchBookingNormPg,
    upsertBookingNormPg,
  } = dependencies;

function _asBookingsArray(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.bookings)) return data.bookings;
  if (Array.isArray(data?.rows)) return data.rows;
  if (Array.isArray(data?.items)) return data.items;

  // Supporta formato "mappa" (es. {id: booking, ...} o {phone: [booking,...], ...})
  if (data && typeof data === "object") {
    const vals = Object.values(data);
    const flat = [];
    for (const v of vals) {
      if (!v) continue;
      if (Array.isArray(v)) flat.push(...v);
      else if (typeof v === "object") flat.push(v);
    }

    const isBookingLike = (o) =>
      o &&
      typeof o === "object" &&
      (o.eventId || o.startTime || o.start || o.datetime || o.date) &&
      (o.service || o.serviceName || o.professionalEmail || o.professionalName);

    const out = flat.filter(isBookingLike);
    if (out.length) return out;
  }

  return [];
}

function loadBookings() {
  // Sync: usiamo cache in RAM (riempita da PostgreSQL all’avvio).
  if (!Array.isArray(shared.__bookingsCache)) shared.__bookingsCache = [];
  return shared.__bookingsCache;
}

function enqueueBookingsForRetry(records) {
  if (__pgWriteQueue.length + records.length > __MAX_RETRY_ITEMS) {
    log('error', '[bookings] Coda retry piena: intervento richiesto', {
      queued: __pgWriteQueue.length, rejected: records.length
    });
    return false;
  }
  __pgWriteQueue.push(...records);
  return true;
}

async function __drainPgWriteQueue() {
  if (shared.__retryBusy || !__pgWriteQueue.length) return;
  shared.__retryBusy = true;
  try {
    const batch = __pgWriteQueue.splice(0, __pgWriteQueue.length);
    try {
      await bulkUpsertBookingsNormPg(batch);
      // Ricaricare invece di sovrascrivere altri salvataggi concurrenti.
      await __initBookingsCacheFromPg();
      log('info', '[bookings] Retry PostgreSQL completato', { count: batch.length });
    } catch (e) {
      if (isRetryableBookingDbError(e)) {
        __pgWriteQueue.unshift(...batch);
      } else {
        log('error', '[bookings] Retry bloccato da errore permanente', { code: e?.code || 'unknown' });
      }
    }
  } finally {
    shared.__retryBusy = false;
  }
}

function _bkDigits(v) {
  return String(v || "").replace(/\D/g, "");
}

function _bkPhoneKey(v) {
  let d = _bkDigits(v);
  // normalizza Italia: +39 / 0039 / 39
  d = d.replace(/^00?39/, "").replace(/^39/, "");
  return d;
}

function _bkToISO(v) {
  if (!v) return null;
  if (v instanceof Date) {
    const t = v.getTime();
    return Number.isFinite(t) ? v.toISOString() : null;
  }
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v).toISOString();
  const d = new Date(String(v));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function _bkEnsureTimes(b) {
  if (!b || typeof b !== "object") return b;

  // duration
  const durMin = Number(b.durationMin ?? b.duration ?? b.minutes ?? 0) || 0;
  if (durMin > 0) b.durationMin = durMin;

  // start
  const startISO = _bkToISO(
    b.startTime ?? b.start ?? b.datetime ?? b.date ?? b.when ?? b.day ?? null
  );
  if (startISO) b.startTime = startISO;

  const startMs = Number(b.startMs);
  const sMs = Number.isFinite(startMs) ? startMs : startISO ? Date.parse(startISO) : NaN;
  if (Number.isFinite(sMs)) b.startMs = sMs;

  // end (se manca o è incoerente, ricostruiscilo da duration)
  const endISO = _bkToISO(b.endTime ?? b.end ?? null);
  let eMs = Number(b.endMs);
  if (!Number.isFinite(eMs)) {
    if (endISO) eMs = Date.parse(endISO);
    else if (Number.isFinite(sMs) && durMin > 0) eMs = sMs + durMin * 60_000;
  }
  if (Number.isFinite(eMs) && Number.isFinite(sMs) && eMs > sMs) {
    b.endMs = eMs;
    b.endTime = new Date(eMs).toISOString();
  }

  // phone
  if (b.clientPhone) b.clientPhone = _bkDigits(b.clientPhone);
  if (!b.clientPhone && b.phone) b.clientPhone = _bkDigits(b.phone);

  // service
  if (!b.service && b.serviceName) b.service = b.serviceName;

  return b;
}

async function persistBooking(rec) {
  try {
    if (!rec || typeof rec !== "object") return false;

    if (!shared.__bookingsDBOk) await __initBookingsCacheFromPg();
    if (!shared.__bookingsDBOk) return false;
    const arr = loadBookings();
    const nowIso = new Date().toISOString();

    const incoming = _bkEnsureTimes({
      ...rec,
      updatedAt: nowIso,
      createdAt: rec.createdAt || nowIso,
    });

    // Normalizza service_id/serviceId per compatibilità con bulkUpsertBookingsNormPg -> appointments
    if ((incoming.service_id == null && incoming.serviceId == null) && incoming.service) {
      try {
        // Passo 1: mappa in RAM
        if (shared.__svcNameToId.size === 0) await __loadIdMaps();
        let sid = shared.__svcNameToId.get(String(incoming.service || "")) || null;

        // Passo 2: query diretta al DB se la mappa non ha il servizio
        // (es. il servizio è stato aggiunto dopo l'avvio e il refresh non è ancora avvenuto)
        if (!sid && __pgPool) {
          const rows = await __pgQuery(
            `SELECT service_id FROM public.services
                         WHERE is_active = true AND lower(service_name) = lower($1) LIMIT 1`,
            [String(incoming.service || "")]
          );
          if (rows && rows[0]) sid = Number(rows[0].service_id) || null;
        }

        if (sid) {
          incoming.serviceId = sid;
          incoming.service_id = sid;
        } else {
          log("warn", "[persistBooking] service_id non trovato né in mappa né in DB", {
            service: incoming.service,
            mapSize: shared.__svcNameToId.size,
          });
        }
      } catch (e) {
        log("warn", "[persistBooking] errore risoluzione service_id", {
          error: String(e?.message || e)
        });
      }
    }

    // opzionale: normalizza professional_id
    if ((incoming.professional_id == null && incoming.professionalId == null) && incoming.professionalEmail) {
      try {
        if (shared.__proEmailToId.size === 0) await __loadIdMaps();
        const pid = shared.__proEmailToId.get(String(incoming.professionalEmail || "").toLowerCase()) || null;
        if (pid) {
          incoming.professionalId = pid;
          incoming.professional_id = pid;
        } else {
          log("warn", "[persistBooking] professionalEmail non trovata in __proEmailToId", {
            email: incoming.professionalEmail,
            mapSize: shared.__proEmailToId.size,
          });
        }
      } catch (e) {
        log("warn", "[persistBooking] errore risoluzione professional_id", {
          error: String(e?.message || e)
        });
      }
    }

    const inPhoneKey = _bkPhoneKey(incoming.clientPhone || incoming.phone || "");
    const inStartISO = _bkToISO(
      incoming.startTime ||
      incoming.startMs ||
      incoming.start ||
      incoming.datetime ||
      incoming.date ||
      incoming.day
    );

    // Stesso evento = stessa prenotazione. Senza evento si riconosce un doppione
    // da numero + orario, ma mai fondendo una prenotazione gia' annullata.
    const cancelled = b => /cancel|annull/i.test(String(b?.status || ''));
    const idx = incoming.eventId ?
      arr.findIndex(b => b?.eventId === incoming.eventId) :
      arr.findIndex(b => inPhoneKey && inStartISO && !cancelled(b) &&
        _bkPhoneKey(b?.clientPhone || b?.phone || '') === inPhoneKey &&
        _bkToISO(b?.startTime || b?.startMs || null) === inStartISO);

    const appointmentId = await upsertBookingNormPg(idx >= 0 ? { ...arr[idx], ...incoming } : incoming);
    const [saved] = await listBookingsNormPg({ appointmentId });
    const record = saved || { ...incoming, appointmentId };
    const at = arr.findIndex(b => b?.appointmentId === appointmentId);
    if (at >= 0) arr[at] = record; else arr.push(record);
    return true;
  } catch (e) {
    // FIX (silent catch): logga l'eccezione invece di inghiottirla silenziosamente
    log("error", "[persistBooking] eccezione non gestita", {
      error: String(e?.message || e)
    });
    return false;
  }
}

/** Patch mirata su PostgreSQL, poi riallinea solo quel record nella cache. */
async function applyBookingPatch(index, patch) {
  const arr = loadBookings();
  const current = arr[index];
  if (!current) return false;
  try {
    const saved = await patchBookingNormPg(
      { appointmentId: current.appointmentId || null, eventId: current.eventId || null }, patch);
    if (!saved) return false;
    // La cache puo' essere stata ricaricata durante la query: ritrova la riga.
    const at = arr.findIndex(b => b && (b.appointmentId === saved.appointmentId ||
      (saved.eventId && b.eventId === saved.eventId)));
    if (at >= 0) arr[at] = { ...arr[at], ...saved };
    else arr.push(saved);
    return true;
  } catch (error) {
    log('error', '[bookings] Aggiornamento fallito', { code: error?.code || 'unknown' });
    return false;
  }
}

async function updateBookingByEventId(eventId, patch) {
  if (!eventId) return false;
  const index = loadBookings().findIndex(b => b?.eventId === eventId);
  return index < 0 ? false : applyBookingPatch(index, patch);
}

async function updateBookingByComposite(match, patch) {
  if (!match) return false;
  const targetISO = _bkToISO(
    match.startTime ?? match.startMs ?? match.start ?? match.datetime ?? match.date ?? match.day ?? null
  );
  const phoneKey = _bkPhoneKey(match.clientPhone || match.phone || "");
  if (!targetISO || !phoneKey) return false;
  const index = loadBookings().findIndex(b => {
    const bISO = _bkToISO(
      b?.startTime ?? b?.startMs ?? b?.start ?? b?.datetime ?? b?.date ?? b?.day ?? null
    );
    return bISO === targetISO && _bkPhoneKey(b?.clientPhone || b?.phone || '') === phoneKey;
  });
  return index < 0 ? false : applyBookingPatch(index, patch);
}

function getUpcomingBookingByPhone(phone) {
  // === corpo di getUpcomingBookingByPhone ===
  try {
    const digits = (s) => String(s || "").replace(/\D/g, "");
    const normPhone = (s) => {
      let d = digits(s);
      // normalizza +39 / 0039 / 039
      d = d.replace(/^00?39/, "").replace(/^39/, "");
      return d;
    };
    const phoneMatch = (a, b) => {
      const A = normPhone(a);
      const B = normPhone(b);
      // Numero intero: le ultime cifre possono coincidere fra clienti diversi.
      return !!A && A === B;
    };

    const rows = loadBookings();
    if (!Array.isArray(rows) || !rows.length) return null;

    const now = Date.now();
    const toTs = (b) =>
      Date.parse(b.startTime || b.start || b.date || b.datetime || "");

    const matches = rows
      .filter((b) => {
        if (!b) return false;
        const ts = toTs(b);
        if (!Number.isFinite(ts) || ts < now) return false; // solo future
        const status = String(b.status || b.state || "").toLowerCase();
        if (/(cancel|annull|deleted)/.test(status)) return false;
        const p =
          b.clientPhone ||
          b.phone ||
          b.customerPhone ||
          b.whatsapp ||
          b.contact ||
          "";
        return phoneMatch(p, phone);
      })
      .sort((a, b) => toTs(a) - toTs(b));

    const first = matches[0] || null;
    if (first && !first.service && first.serviceName)
      first.service = first.serviceName;
    return first;
  } catch (e) {
    log("warn", "getUpcomingBookingByPhone failed", e?.message || e);
    return null;
  }
}

function getUserActiveBookingsAll(phoneOrChatId) {
  try {
    const rows = loadBookings();
    if (!Array.isArray(rows) || !rows.length) return [];

    const now = Date.now();
    const want = _bkPhoneKey(phoneOrChatId);

    const phoneMatch = (x) => {
      const got = _bkPhoneKey(x);
      // Numero intero: altrimenti si potrebbe vedere o disdire l'appuntamento di un'altra persona.
      return !!want && want === got;
    };

    const toTs = (b) => {
      const ms = Number(b?.startMs);
      if (Number.isFinite(ms)) return ms;
      const iso = _bkToISO(b?.startTime || b?.start || b?.datetime || b?.date || b?.day || null);
      const t = iso ? Date.parse(iso) : NaN;
      return Number.isFinite(t) ? t : NaN;
    };

    const out = rows
      .filter((b) => {
        const ts = toTs(b);
        if (!Number.isFinite(ts) || ts < now) return false;

        const st = String(b.status || b.state || "").toLowerCase();
        if (/(cancel|annull|deleted)/.test(st)) return false;

        const candidates = [
          b.clientPhone,
          b.customerPhone,
          b.phone,
          b.whatsapp,
          b.clientChatId,
          b.chatId,
        ];
        return candidates.some((c) => phoneMatch(c));
      })
      .sort((x, y) => toTs(x) - toTs(y));

    for (const x of out) _bkEnsureTimes(x);
    return out;
  } catch {
    return [];
  }
}

async function markBookingCancelled(eventId) {
  const ok = await updateBookingByEventId(eventId, {
    status: "cancelled",
    cancelledAt: new Date().toISOString(),
  });
  if (!ok) {
    try {
      log("warn", "[bookings] markBookingCancelled: eventId non trovato", {
        eventId
      });
    } catch (err) {
      log("warn", "[CATCH] Errore ignorato", {
        error: String(err)
      }); //  FIX Bug #17
    }
  }
}

function slotOverlapsExistingBookings(proEmail, s, e, opts = {}) {
  const day = new Date(s);
  const ignoreChatId = opts && opts.ignoreChatId ? String(opts.ignoreChatId) : null;

  // include anche hold altrui (ma possiamo ignorare il nostro hold quando serve)
  const booked = getBusyIntervalsForDay(day, proEmail, {
    ignoreChatId
  }) || [];
  for (const [bs, be] of booked)
    if (s < be && bs < e) return true;
  return false;
}

function hasFutureBookingsForPhone(phone) {
  try {
    const all = loadBookings();
    const now = Date.now();
    return all.some((b) => {
      const p = (b.phone || b.clientPhone || b.client_phone || "").replace(
        /\D+/g,
        ""
      );
      const when = new Date(
        b.start || b.startTime || b.start_date || b.when || 0
      ).getTime();
      return _bkPhoneKey(p) === _bkPhoneKey(phone) && when && when >= now;
    });
  } catch {
    return false;
  }
}

  return { _asBookingsArray, loadBookings, enqueueBookingsForRetry, __drainPgWriteQueue, _bkDigits, _bkPhoneKey, _bkToISO, _bkEnsureTimes, persistBooking, updateBookingByEventId, updateBookingByComposite, getUpcomingBookingByPhone, getUserActiveBookingsAll, markBookingCancelled, slotOverlapsExistingBookings, hasFutureBookingsForPhone };
}
