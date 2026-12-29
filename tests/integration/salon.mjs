/**
 * Salone di prova: il bot vero e PostgreSQL vero, finti solo Google Calendar e WhatsApp.
 * L'orologio e' fermo a martedi 29 dicembre 2026, 15:30, e avanza a ogni messaggio.
 */
import { mock } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetDatabase, testPool } from './helpers.mjs';

process.env.TZ = 'Europe/Rome';
export const NOW = new Date(2026, 11, 29, 15, 30);
export const SALON = 'salone@example.com', GIULIA = 'giulia@example.com', MARTA = 'marta@example.com';

export function fakeCalendar() {
  const events = new Map();
  let failing = false;
  const guard = () => { if (failing) throw Object.assign(new Error('offline'), { code: 503 }); };
  const find = (calendarId, eventId) => {
    const event = events.get(eventId);
    if (!event || event.calendarId !== calendarId) throw Object.assign(new Error('not found'), { code: 404 });
    return event;
  };
  const inWindow = (event, min, max) => (!max || Date.parse(event.start.dateTime) < Date.parse(max)) &&
    (!min || Date.parse(event.end.dateTime) > Date.parse(min));
  return {
    events, offline: value => { failing = value; },
    block(calendarId, start, end, id = `ext${events.size}`) {
      events.set(id, { id, calendarId, summary: 'impegno', start: { dateTime: start }, end: { dateTime: end } });
    },
    api: {
      calendars: { get: async () => { guard(); return { data: {} }; } },
      freebusy: { query: async ({ requestBody }) => {
        guard();
        return { data: { calendars: Object.fromEntries(requestBody.items.map(({ id }) => [id, {
          busy: [...events.values()].filter(e => e.calendarId === id && inWindow(e, requestBody.timeMin, requestBody.timeMax))
            .map(e => ({ start: e.start.dateTime, end: e.end.dateTime })) }])) } };
      } },
      events: {
        insert: async ({ calendarId, requestBody }) => {
          guard();
          if (events.has(requestBody.id)) throw Object.assign(new Error('conflict'), { code: 409 });
          const event = { ...requestBody, calendarId, status: 'confirmed' };
          events.set(event.id, event);
          return { data: event };
        },
        get: async ({ calendarId, eventId }) => { guard(); return { data: find(calendarId, eventId) }; },
        list: async ({ calendarId, timeMin, timeMax }) => { guard(); return { data: { nextSyncToken: 'token', items: [...events.values()]
          .filter(e => e.calendarId === calendarId && inWindow(e, timeMin, timeMax)) } }; },
        update: async ({ calendarId, eventId, requestBody }) => { guard(); return { data: Object.assign(find(calendarId, eventId), requestBody) }; },
        patch: async ({ calendarId, eventId, requestBody }) => { guard(); return { data: Object.assign(find(calendarId, eventId), requestBody) }; },
        move: async ({ calendarId, eventId, destination }) => { guard(); return { data: Object.assign(find(calendarId, eventId), { calendarId: destination }) }; },
        delete: async ({ calendarId, eventId }) => { guard(); find(calendarId, eventId); events.delete(eventId); return {}; },
      },
    },
  };
}

const CATALOG = {
  professionals: { [GIULIA]: { name: 'Giulia Bianchi' }, [MARTA]: { name: 'Marta Verdi' } },
  services: {
    Manicure: { durationMin: 30, price: 25, professionals: [GIULIA, MARTA], synonyms: ['unghie'] },
    'Taglio donna': { durationMin: 45, price: 35, professionals: [GIULIA], synonyms: ['taglio'] },
    Piega: { durationMin: 30, price: 20, professionals: [GIULIA, MARTA], synonyms: ['messa in piega'] },
  },
  businessHours: { ...Object.fromEntries([1, 2, 3, 4, 5].map(d => [d, ['09:00', '18:00']])), 6: ['09:00', '13:00'] },
  closedDays: [7],
  lunchBreaks: Object.fromEntries([1, 2, 3, 4, 5].map(d => [d, ['13:00', '14:00']])),
  unavailability: {},
};

export async function openSalon() {
  const db = testPool();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'synk-salon-'));
  Object.assign(process.env, { DATABASE_URL: process.env.TEST_DATABASE_URL, APP_DATA_DIR: data, CALENDAR_ID: SALON, SALON_NAME: 'Salone Prova',
    SALON_PHONE: '0536 000000', SALON_ADDRESS: 'Via Prova 1, Sassuolo', ADMIN_TOKEN: 'x'.repeat(40), AI_ENABLED: '0', NODE_ENV: 'test', LOG_LEVEL: 'error',
    GOOGLE_CREDENTIALS_JSON: '{"client_email":"test@example.com","private_key":"x"}', CALENDAR_OUTBOX_ENABLED: '1', CALENDAR_INBOUND_SYNC: '1' });
  delete process.env.REQUIRE_FINAL_CONFIRM;

  await resetDatabase(db);
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(CATALOG));
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['scripts/db/migrate-json-to-pg.mjs'], { env: process.env, stdio: 'ignore' });

  mock.timers.enable({ apis: ['Date'], now: NOW });
  const calendar = fakeCalendar();
  const { google } = await import('googleapis');
  google.auth.JWT.prototype.authorize = async () => ({});
  google.calendar = () => calendar.api;

  const { seedHolidayClosures } = await import('../../src/services/holiday-closures.js');
  await seedHolidayClosures(db);
  const core = await import('../../src/core/util.js');
  const gcal = await import('../../src/services/gcal.js');
  const { createInboundHandler } = await import('../../src/services/inbound-messages.js');
  const { createMultiBookingConversation } = await import('../../src/services/multi-booking-chat.js');

  const outbox = [];
  const client = { sendText: async (to, body) => { outbox.push({ to, body }); return `id-${outbox.length}`; } };
  const send = (to, body) => core.safeSend(client, to, body);
  const multiBooking = createMultiBookingConversation({ db, send, calendarClient: gcal.getCalendarClient, core });
  const inbound = createInboundHandler({ db, client, core, multiBooking });

  // Il flusso si richiama da solo con setTimeout: si aspetta che smetta di scrivere.
  const settle = async before => {
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    for (let waited = 0, seen = -1; waited < 2000; waited += 50) {
      await pause(50);
      if (outbox.length === seen && (outbox.length > before || waited >= 300)) return;
      seen = outbox.length;
    }
  };
  let people = 0;
  return {
    db, core, gcal, calendar, client, outbox, send,
    tick: ms => mock.timers.tick(ms),
    setTime: date => mock.timers.setTime(date.getTime()),
    /** Ricarica cio' che in produzione si ricarica ogni 60-90 secondi. */
    async refresh() { await gcal.ensureRuntimeConfig(true); gcal.clearBusyCache(); await core.refreshServicesCache(); await core.refreshBookingsCache(); },
    /** Una cliente nuova: `say` manda messaggi e restituisce l'ultima risposta del bot. */
    person(number = String(393330000000 + ++people)) {
      const chatId = `${number}@c.us`;
      return {
        chatId, number,
        async say(...messages) {
          let answer = '';
          for (const body of messages) {
            const before = outbox.length;
            mock.timers.tick(5000);
            await inbound({ from: chatId, body, id: `m${Math.random()}` });
            await settle(before);
            answer = outbox.slice(before).filter(m => m.to === chatId && !/^Ti risponde l'assistente/.test(m.body)).map(m => m.body).join('\n---\n');
          }
          return answer;
        },
      };
    },
    async appointments() {
      const result = await db.query(`SELECT a.appointment_id AS id, a.status, c.full_name AS client, cal.calendar_id AS calendar,
        to_char(a.start_time AT TIME ZONE 'Europe/Rome','YYYY-MM-DD HH24:MI') AS at, p.full_name AS pro,
        round(extract(epoch FROM a.end_time-a.start_time)/60)::int AS minutes,
        (SELECT string_agg(s.service_name,' + ' ORDER BY x.sort_order,s.service_name) FROM appointment_services x JOIN services s USING(service_id)
          WHERE x.appointment_id=a.appointment_id) AS services
        FROM appointments a JOIN clients c USING(client_id) JOIN professionals p USING(professional_id)
        LEFT JOIN appointment_calendar cal USING(appointment_id) ORDER BY a.appointment_id`);
      return result.rows;
    },
    async reset() {
      await db.query('TRUNCATE appointments, clients, chat_sessions, chat_handoffs, calendar_outbox, calendar_booking_sagas, professional_time_off, professional_unavailable_weekdays RESTART IDENTITY CASCADE');
      calendar.events.clear(); calendar.offline(false); outbox.length = 0;
      await this.refresh();
      // lascia scadere gli slot trattenuti dalle conversazioni del test precedente
      const start = Date.now();
      mock.timers.setTime(start + 6 * 3_600_000);
      await core.fetchSlots({ service: 'Manicure', day: new Date(2027, 0, 12, 12) });
      mock.timers.setTime(start);
      gcal.clearBusyCache();
    },
    async close() { mock.timers.reset(); await db.end(); fs.rmSync(data, { recursive: true, force: true }); setTimeout(() => process.exit(), 200).unref(); },
  };
}
