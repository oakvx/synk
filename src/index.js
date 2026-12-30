import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './storage/data-paths.js';
import { createPgPool } from './storage/postgres.js';
import { loadAndVerifyLicense, storeLicense, verifyLicenseText } from './licensing/license-utils.js';
import { createLicenseMonitor } from './licensing/license-monitor.js';
import { log } from './core/util/logger.js';
import { count, withTrace } from './observability/metrics.js';
import { startAdminServer } from './services/admin-server.js';
import { createWhatsAppClient } from './services/whatsapp-provider.js';
import { createWhatsAppSupervisor } from './services/whatsapp-supervisor.js';
import { createInboundHandler } from './services/inbound-messages.js';
import { markOnline, recoverMissedMessages } from './services/missed-messages.js';
import { createMessageDispatcher } from './services/message-dispatcher.js';
import { createPersistentMessageInbox } from './services/message-inbox.js';
import { createMultiBookingConversation } from './services/multi-booking-chat.js';
import { getSalonSettings } from './services/salon-settings.js';
import { applySalonSettings } from './services/salon-profile.js';
import { seedHolidayClosures } from './services/holiday-closures.js';
import { pruneOldChatMessages } from './services/salon-operations.js';
import { pruneAgendaEvents, sendTeamNotices } from './services/team-notices.js';
import { createAlertMonitor, sendOperationalAlert, smtpSettings } from './services/anomaly-alerts.js';
import { isCalendarPaused } from './services/calendar-maintenance.js';
import { reconcileCalendarSagas } from './services/calendar-saga.js';
import { drainCalendarOutbox } from './services/calendar-outbox.js';
import { createAndLinkCalendarBooking, updateCalendarBookingSummary } from './services/calendar-outbox-booking.js';
import { runCalendarSync } from './services/reconciliation/runner.js';
import { offerVerifiedSlot, pruneWaitlist } from './services/waitlist/waitlist.js';
import { verifyReleasedSlot } from './services/waitlist/availability.js';
import { cancelCalendarEvent, createCalendarEvent, ensureRuntimeConfig, getCalendarClient, patchCalendarSchedule,
  updateCalendarEvent } from './services/gcal.js';

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE;

function validateEnvironment() {
  const required = ['DATABASE_URL', 'CALENDAR_ID', 'ADMIN_TOKEN'];
  const missing = required.filter(key => !process.env[key]?.trim());
  if (!process.env.LICENSE_PUBLIC_KEY_PEM && !process.env.LICENSE_PUBLIC_KEY_FILE) {
    missing.push('LICENSE_PUBLIC_KEY_PEM oppure LICENSE_PUBLIC_KEY_FILE');
  }
  if (!process.env.GOOGLE_CREDENTIALS_JSON && !process.env.GOOGLE_CREDENTIALS_B64 && !process.env.GOOGLE_APPLICATION_CREDENTIALS &&
    !fs.existsSync(path.join(DATA_DIR, 'google-credentials.json'))) {
    missing.push('credenziali Google Service Account');
  }
  if (missing.length) throw new Error(`Configurazione mancante: ${missing.join(', ')}`);
  if (process.env.ADMIN_TOKEN.trim().length < 32) throw new Error('ADMIN_TOKEN deve contenere almeno 32 caratteri');
}

async function ensureLicense() {
  // Explicit deployment configuration takes precedence over a previously stored license.
  const text = process.env.LICENSE_TEXT || process.env.LICENSE_CODE;
  const file = process.env.LICENSE_FILE;
  if (text || file) {
    const license = text || fs.readFileSync(file, 'utf8');
    await verifyLicenseText(license);
    await storeLicense(license);
    return;
  }
  try {
    await loadAndVerifyLicense();
    return;
  } catch (error) {
    if (process.env.NODE_ENV === 'production' || !process.stdin.isTTY) throw error;
  }
  const { createInterface } = await import('node:readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const lic = (await rl.question('Riga LIC=: ')).trim();
    const sig = (await rl.question('Riga SIG=: ')).trim();
    await storeLicense(`LIC=${lic}\nSIG=${sig}\n`);
  } finally {
    rl.close();
  }
}

function integerSetting(name, fallback, min, max) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} deve essere compreso tra ${min} e ${max}`);
  return value;
}

async function main() {
  validateEnvironment();
  const retentionDays = integerSetting('CHAT_RETENTION_DAYS', 90, 7, 730);
  const licenseMinutes = integerSetting('LICENSE_CHECK_INTERVAL_MINUTES', 15, 1, 1440);
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  await ensureLicense();

  const db = createPgPool();
  const code = error => ({ code: error?.code || 'unavailable' });
  const reloadSettings = () => getSalonSettings(db).then(settings => applySalonSettings(settings));
  await reloadSettings().catch(error => log('warn', 'salon_settings_load_failed', code(error)));

  // Il nucleo legge configurazione e agenda all'import: va caricato dopo le impostazioni.
  const core = await import('./core/util.js');
  const status = { licenseStatus: 'valid', startedAt: Date.now(), online: false, qrDataUrl: null, qrUpdatedAt: 0,
    dbOnline: false, dbPool: db, lastError: null, lastCalendarRecoveryAt: null, lastInboundSyncAt: null,
    lastInboundSyncStatus: 'disabled', queueSnapshot: null, whatsappNumber: null, whatsappSince: null, whatsappError: null, whatsappRetryAt: null };
  const actions = { sendText: null };
  const server = await startAdminServer(status, actions);

  const timers = [];
  let closing = false;
  /** Lavoro periodico con guardia anti-rientro: un giro lento non si accavalla mai. */
  const every = (ms, name, work, { now = false, when = () => true } = {}) => {
    let running = false;
    const run = async () => {
      if (running || closing || !when()) return;
      running = true;
      try { await work(); }
      catch (error) { count(`${name}_failed`); log('warn', `${name}_failed`, code(error)); }
      finally { running = false; }
    };
    timers.push(setInterval(run, ms));
    return now ? run() : Promise.resolve();
  };
  const calendarActive = () => !isCalendarPaused();
  const canMessage = () => status.online && calendarActive();

  // ---- Agenda e manutenzione: girano sempre, anche con WhatsApp scollegato ----
  const checkDatabase = async () => {
    try { await db.query({ text: 'SELECT 1', query_timeout: 3000 }); status.dbOnline = true; }
    catch (error) { status.dbOnline = false; throw error; }
  };
  await every(30 * SECOND, 'database_healthcheck', checkDatabase, { now: true });
  every(MINUTE, 'bookings_cache_refresh', core.refreshBookingsCache, { when: () => status.dbOnline });
  every(90 * SECOND, 'salon_config_reload', () => Promise.all([core.refreshServicesCache(), ensureRuntimeConfig(true), reloadSettings()]));
  every(2 * MINUTE, 'calendar_saga_recovery', async () => {
    const result = await reconcileCalendarSagas({ db, cancelEvent: cancelCalendarEvent, logger: log });
    status.lastCalendarRecoveryAt = new Date().toISOString();
    if (result.repaired) count('calendar_events_compensated', result.repaired);
    if (result.needsAttention) count('calendar_sagas_attention_required', result.needsAttention);
  }, { now: true, when: calendarActive });
  every(2 * MINUTE, 'calendar_inbound_sync', async () => {
    try {
      const result = await runCalendarSync(db, { logger: log });
      status.lastInboundSyncAt = new Date().toISOString();
      status.lastInboundSyncStatus = result.status;
      if (result.counts?.conflict) count('calendar_inbound_conflicts', result.counts.conflict);
      if (result.counts?.applied) { count('calendar_inbound_applied', result.counts.applied); await core.refreshBookingsCache(); }
    } catch (error) { status.lastInboundSyncStatus = 'error'; throw error; }
  }, { now: true, when: () => calendarActive() && process.env.CALENDAR_INBOUND_SYNC === '1' });
  every(HOUR, 'waitlist_prune', () => pruneWaitlist(db));
  every(24 * HOUR, 'holiday_closures', () => seedHolidayClosures(db), { now: true });
  every(24 * HOUR, 'chat_retention', () => pruneOldChatMessages(db, retentionDays), { now: true });
  every(24 * HOUR, 'agenda_events_retention', () => pruneAgendaEvents(db), { now: true });

  const offerReleasedSlot = async ({ start, end, professionalId, serviceId }) => {
    if (!canMessage() || Date.parse(start) <= Date.now()) return;
    const result = await db.query(`SELECT email FROM public.professional_emails
      WHERE professional_id=$1 ORDER BY email LIMIT 1`, [professionalId]);
    const email = result.rows[0]?.email;
    if (!email) return;
    await offerVerifiedSlot({ db, start, end, professionalId, serviceId,
      verifyAvailability: () => verifyReleasedSlot({ db, start, end, professionalId, professionalEmail: email }),
      notify: (to, message) => whatsapp.sendText(to, message) });
  };
  if (process.env.CALENDAR_OUTBOX_ENABLED === '1') {
    every(15 * SECOND, 'calendar_outbox', async () => {
      const result = await drainCalendarOutbox({ pool: db, cancel: cancelCalendarEvent, reschedule: patchCalendarSchedule,
        update: job => (job.payload?.appointmentId ?
          updateCalendarBookingSummary({ pool: db, job, getCalendarClient }) :
          updateCalendarEvent({ ...job.payload, eventId: job.event_id, calendarId: job.calendar_id })),
        create: job => createAndLinkCalendarBooking({ pool: db, job, createEvent: createCalendarEvent }),
        onCancelled: offerReleasedSlot, logger: log });
      if (result.done) count('calendar_outbox_done', result.done);
    }, { now: true, when: calendarActive });
  }

  // Avvisi esterni solo se il salone ha configurato SMTP: codici di stato, mai dati di clienti.
  let mail = null;
  try { mail = smtpSettings(); } catch { log('warn', 'alert_email_not_configured', { code: 'invalid_smtp' }); }
  const monitorAlerts = createAlertMonitor({ state: status, send: alert => sendOperationalAlert(alert, mail), logger: log });
  every(MINUTE, 'operational_alerts', async () => {
    let attention = false;
    if (status.dbOnline) {
      const result = await db.query(`SELECT EXISTS(SELECT 1 FROM public.calendar_outbox WHERE status='attention') AS yes`);
      attention = Boolean(result.rows[0]?.yes);
    }
    await monitorAlerts({ attention });
  }, { when: () => Boolean(mail) });

  // ---- WhatsApp ----
  const inbox = createPersistentMessageInbox(db);
  every(24 * HOUR, 'message_inbox_prune', () => inbox.prune());
  const inflight = new Set();
  let accepting = false; // si apre solo a sessione pronta e licenza ricontrollata
  let supervisor;
  /** Riferimento stabile: resta valido quando la sessione viene ricreata. */
  const whatsapp = {
    sendText: (to, message) => {
      const client = supervisor?.client();
      if (!client) throw Object.assign(new Error('WHATSAPP_NOT_READY'), { code: 'WHATSAPP_NOT_READY' });
      return client.sendText(to, message);
    },
  };
  const sendText = (to, message) => core.safeSend(whatsapp, to, message);
  const multiBooking = process.env.MULTI_BOOKING_WHATSAPP_ENABLED === '0' ? null :
    createMultiBookingConversation({ db, send: sendText, calendarClient: getCalendarClient, core });
  const handleInbound = createInboundHandler({ db, client: whatsapp, core, multiBooking, status });
  const dispatcher = createMessageDispatcher({ inbox, handle: message => withTrace(() => handleInbound(message)) });
  status.queueSnapshot = dispatcher.snapshot;

  const shutdown = async (exitCode = 0) => {
    if (closing) return;
    closing = true;
    accepting = false;
    status.online = false;
    actions.sendText = null;
    supervisor?.beginShutdown();
    timers.forEach(clearInterval);
    stopReviewLoop();
    server.close();
    // Lascia finire una prenotazione in corso; la saga copre un'interruzione oltre questa finestra.
    setTimeout(() => process.exit(exitCode), 20 * SECOND).unref();
    await Promise.race([Promise.allSettled([...inflight]), new Promise(resolve => setTimeout(resolve, 12 * SECOND))]);
    await supervisor?.stop().catch(() => {});
    await db.end().catch(() => {});
    process.exit(exitCode);
  };
  const stopReviewLoop = core.startReviewFollowupsLoop(whatsapp, { intervalMinutes: 30, lookbackDays: 3,
    minAfterEndMinutes: 15, batchLimit: 20, alignToHalfHour: true, isSuspended: () => !canMessage() });
  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
  process.once('uncaughtException', error => { log('error', 'Errore fatale', { error: error.message }); void shutdown(1); });
  process.once('unhandledRejection', error => { log('error', 'Promise non gestita', { error: error?.message || 'unknown' }); void shutdown(1); });

  const license = createLicenseMonitor({
    readLicense: async () => {
      const configured = process.env.LICENSE_TEXT || process.env.LICENSE_CODE;
      if (configured) return configured;
      if (process.env.LICENSE_FILE) return fs.readFileSync(process.env.LICENSE_FILE, 'utf8');
      const saved = await loadAndVerifyLicense();
      return fs.readFileSync(saved.file, 'utf8');
    },
    verify: verifyLicenseText,
    outageGraceMs: Number(process.env.LICENSE_READ_GRACE_MINUTES || 10) * MINUTE,
  });
  const checkLicense = async () => {
    try {
      const result = await license.check();
      status.licenseStatus = license.snapshot().status;
      if (result.degraded) log('warn', 'license_storage_temporarily_unavailable');
      return true;
    } catch (error) {
      status.licenseStatus = 'invalid';
      log('error', 'Licenza non valida durante il funzionamento', { code: error?.code || 'invalid_license' });
      void shutdown(1);
      return false;
    }
  };
  every(licenseMinutes * MINUTE, 'license_check', checkLicense);

  supervisor = createWhatsAppSupervisor({
    status, logger: log,
    createClient: ({ onFatal }) => createWhatsAppClient({ status, logger: log, onFatal }),
    onReady: async client => {
      if (!(await checkLicense()) || closing) return;
      accepting = true;
      status.whatsappError = null;
      actions.sendText = whatsapp.sendText;
      status.whatsappNumber = client.ownNumber?.() || null;
      log('info', 'WhatsApp pronto');
      try {
        const missed = await recoverMissedMessages({ db, client });
        if (missed) { count('whatsapp_messages_recovered', missed); log('info', 'whatsapp_missed_messages', { count: missed }); }
        await markOnline(db);
      } catch (error) { log('warn', 'whatsapp_missed_messages_failed', code(error)); }
    },
    onDown: () => { accepting = false; actions.sendText = null; },
    onMessage: message => {
      if (closing || !accepting) return;
      const task = dispatcher.submit(message);
      inflight.add(task);
      void task.then(result => {
        if (result.reason === 'duplicate') count('whatsapp_messages_duplicate');
        if (result.reason === 'queue_full' || result.reason === 'at_capacity') {
          count('whatsapp_messages_backpressure');
          log('warn', 'whatsapp_message_backpressure', { reason: result.reason });
        }
      }).catch(error => log('error', 'whatsapp_dispatch_error', { code: error?.code || 'unknown' }))
        .finally(() => inflight.delete(task));
    },
  });

  // ---- Messaggi automatici: solo a WhatsApp collegato e agenda attiva ----
  every(MINUTE, 'whatsapp_last_online', () => markOnline(db), { when: () => status.online && accepting });
  every(15 * SECOND, 'whatsapp_state', () => supervisor.client()?.getState(), { when: () => status.online });
  every(5 * MINUTE, 'reminder_day_before', () => core.remind24hTick(sendText, { batchLimit: 200 }),
    { when: () => canMessage() && process.env.REMINDER_DAY_BEFORE !== '0' });
  every(5 * MINUTE, 'reminder_same_day', () => core.confirmAppointmentsTick(sendText, {
    leadMinutes: Number(process.env.CONFIRM_LEAD_MINUTES || 180), windowMinutes: 15, batchLimit: 50 }),
    { when: () => canMessage() && process.env.REMINDER_SAME_DAY !== '0' });

  // A chi lavora qui: ognuno le novita' del suo ruolo, sul numero che ha confermato dal suo telefono.
  every(20 * SECOND, 'team_notices', async () => {
    const { sent } = await sendTeamNotices({ db, send: whatsapp.sendText, logger: log });
    if (sent) count('team_notices_sent', sent);
  }, { when: () => canMessage() && status.dbOnline });

  // Il riscaldamento dei modelli e' facoltativo e non deve ritardare il QR.
  void core.warmModels().catch(() => log('warn', 'Warm-up modelli AI non disponibile'));
  void supervisor.start();
}

main().catch(error => {
  log('error', 'Avvio fallito', { error: error.message });
  process.exit(1);
});
