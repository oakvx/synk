import { checkCalendarSlot } from '../../../services/calendar-guard.js';
/**
 * booking/calendar: extracted from the booking orchestrator.
 * Dependencies are supplied by the compatibility facade (src/core/util.js).
 * Keep domain logic here; new callers should import from the facade until the
 * migration to explicit services is complete.
 */
export function createModule(dependencies, shared) {
  const { GCAL, __pgPool, _createCalendarEvent, _digitsPhone, cfgServiceDuration, cfgServiceItem, config, log, proEmailByName } = dependencies;

async function makeEvent({
  eventId = null,
  calendarId = null,
  serviceName,
  professionalEmail,
  professionalName = null,
  clientPhone,
  customerName = null, // <- arriva dal flow come "customerName"
  startTime,
  durationMin,
  notes = null, // <- verrà rimappato a serviceDetails
  price = null,
  reminders = [{
    method: "popup",
    minutes: 1440
  }],
}) {
  let allergies = null;
  const payload = {
    eventId,
    calendarId: calendarId || professionalEmail,
    serviceName,
    professionalEmail,
    professionalName, // opzionale ma utile per il titolo in gcal
    clientPhone: _digitsPhone(clientPhone),
    clientName: customerName, // <- mapping richiesto da gcal.js
    startTime, // Date o ISO, gcal fa new Date(...)
    durationMin,
    price,
    serviceDetails: notes,
    allergies,
    reminders,
  };
  try {
    // Guard: serve sempre un professionalEmail per creare l'evento
    if (!payload.professionalEmail) {
      throw new Error("professionalEmail mancante (impossibile creare evento)");
    }

    return await _createCalendarEvent(payload);
  } catch (e) {
    log("error", "createCalendarEvent", e?.message || e);
    throw e;
  }
}

/**
 * Ultimo controllo su Google prima di scrivere: evento per evento, non dalla cache.
 * true libero, false occupato; errore CALENDAR_UNAVAILABLE se non si puo' sapere.
 */
async function isSlotFreeOnCalendar({ professionalId, appointmentId = null, start, end }) {
  try {
    const calendar = await GCAL.getCalendarClient();
    const result = await checkCalendarSlot({ db: __pgPool, calendar, defaultCalendarId: process.env.CALENDAR_ID,
      request: { professionalId, appointmentId, start: new Date(start).toISOString(), end: new Date(end).toISOString() } });
    return result.available;
  } catch (cause) {
    throw Object.assign(new Error('Agenda Google non verificabile', { cause }), { code: 'CALENDAR_UNAVAILABLE' });
  }
}

async function updateEventSafe(args) {
  try {
    if (typeof GCAL.updateCalendarEvent === "function") {
      await GCAL.updateCalendarEvent(args);
      return true;
    }
    if (typeof GCAL.updateEvent === "function") {
      await GCAL.updateEvent(args);
      return true;
    }
  } catch (e) {
    log("warn", "updateEventSafe", e?.message || e);
  }
  return false;
}

/** calendarId: l'evento puo' stare sul calendario dell'operatrice (dashboard) o del salone (bot). */
async function cancelEventSafe(eventId, calendarId = null) {
  try {
    if (!eventId) return false;

    // nuova API "pulita"
    if (typeof GCAL.cancelCalendarEvent === "function") {
      await GCAL.cancelCalendarEvent(eventId, calendarId || undefined);
      return true;
    }

    // compat vecchie API object-based
    if (typeof GCAL.deleteEvent === "function") {
      await GCAL.deleteEvent({
        eventId,
        calendarId
      });
      return true;
    }
    if (typeof GCAL.cancelEvent === "function") {
      await GCAL.cancelEvent({
        eventId,
        calendarId
      });
      return true;
    }
  } catch (e) {
    // Deletion is idempotent: a missing event is already cancelled.
    if (e?.code === 'EVENT_NOT_FOUND' || Number(e?.response?.status) === 404) return true;
    log("warn", "cancelEventSafe", { code: e?.code || 'unknown' });
  }
  return false;
}

/** Minuti che il trattamento occupa in agenda: durata di quell'operatrice (o di listino) piu' la pausa dopo. */
function getServiceDurationForPro(serviceName, proId) {
  const runtime = config?.services?.[serviceName] || {};
  const catalog = cfgServiceItem(serviceName) || {};
  const buffer = Math.max(0, Number(runtime.bufferAfterMin) || 0);
  const email = !proId ? null : String(proId).includes("@") ? String(proId) : proEmailByName(proId);
  const own = { ...catalog.professionalDurations, ...runtime.professionalDurations };
  const key = email && Object.keys(own).find(name => name.toLowerCase() === email.toLowerCase());
  const minutes = [key && own[key], runtime.duration, catalog.durationMin, catalog.duration, cfgServiceDuration(serviceName)]
    .map(Number).find(value => Number.isFinite(value) && value > 0);
  return (minutes || 30) + buffer;
}

  return { makeEvent, isSlotFreeOnCalendar, updateEventSafe, cancelEventSafe, getServiceDurationForPro };
}
