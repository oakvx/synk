import { buildReminderMessage, buildReviewMessage } from '../../util/appointment-messages.js';
import { dueForConfirmation, dueForReminder, dueForReview, withinSendingHours } from '../../util/reminder-windows.js';
/**
 * booking/notifications: extracted from the booking orchestrator.
 * Dependencies are supplied by the compatibility facade (src/core/util.js).
 * Keep domain logic here; new callers should import from the facade until the
 * migration to explicit services is complete.
 */
export function createModule(dependencies, shared) {
  const {
    __REVIEW_MENU_INTENTS,
    __isBookingIntentText,
    __looksLikeReviewAnswer,
    atNoon,
    bestServiceBySynonyms,
    cfgServiceItem,
    config,
    formatDateWithWeekdayIT,
    fuzzyServiceSafe,
    loadBookings,
    loadChatDB,
    log,
    matchProFromFreeText,
    norm,
    normalizeRecipientId,
    parseHHMM,
    parseTimeSmart,
    parseUnifiedDate,
    proNameByEmailSafe,
    reply,
    resolveServiceFromText,
    safeParseDateWithLock,
    safeSend,
    saveChatDB,
    updateBookingByEventId,
  } = dependencies;

function __rememberReviewPrompt(chatId, booking) {
  try {
    const db = loadChatDB();
    db[chatId] = db[chatId] || {};
    db[chatId].lastReviewPromptAt = Date.now();
    if (booking && booking.eventId) db[chatId].lastReviewPromptEventId = booking.eventId;
    if (booking && (booking.service || booking.serviceName)) db[chatId].lastReviewPromptService = booking.service || booking.serviceName;
    if (booking && booking.professionalName) db[chatId].lastReviewPromptPro = booking.professionalName;
    saveChatDB(db);
  } catch (e) {
    log("warn", "[review] remember prompt failed:", e?.message || e);
  }
}

function __markReviewReplied(chatId) {
  try {
    const db = loadChatDB();
    db[chatId] = db[chatId] || {};
    db[chatId].lastReviewReplyAt = Date.now();
    saveChatDB(db);
  } catch (e) {
    log("warn", "[review] mark reply failed:", e?.message || e);
  }
}

async function maybeHandleReviewReply(client, chatId, text, state) {
  const msg = String(text || "").trim();
  if (!msg) return false;
  if (__isBookingIntentText(msg)) return false;

  const step = String(state?.step || "");
  const inFlow = !!(step && step !== "collect" && !(step.startsWith && step.startsWith("edit_")));

  // Leggi contesto dal chatdb (se abbiamo appena inviato la richiesta feedback)
  const now = Date.now();
  let withinWindow = false;
  let alreadyReplied = false;
  let svc = null;
  let pro = null;

  try {
    const db = loadChatDB();
    const row = db && db[chatId] ? db[chatId] : null;
    const lastPrompt = Number(row?.lastReviewPromptAt || 0) || 0;
    const lastReply = Number(row?.lastReviewReplyAt || 0) || 0;
    svc = row?.lastReviewPromptService || null;
    pro = row?.lastReviewPromptPro || null;

    const WINDOW_MS = 72 * 60 * 60 * 1000; // 72 ore
    withinWindow = !!(lastPrompt && (now - lastPrompt) < WINDOW_MS);
    alreadyReplied = !!(lastPrompt && lastReply && lastReply > lastPrompt);
  } catch (e) { }

  const looksLike = __looksLikeReviewAnswer(msg);

  // Anti-falso-positivo: "ok/grazie/perfetto" NON sono feedback
  if (/^\s*(?:ok(?:ay)?|va\s+bene|perfetto|grazie(?:\s+mille)?|capito|ricevuto)\s*[!.]*\s*$/i.test(msg)) {
    return false;
  }

  // Rispondi come "feedback" SOLO se abbiamo chiesto davvero una recensione di recente
  if (!withinWindow) return false;

  // Se siamo in mezzo a un flow, intercetta SOLO se il testo è chiaramente feedback
  if (inFlow && !/\b(andat[oa]|tutto\s+(?:bene|ok)|male|pessim|cos[iì]\s*cos[iì])(?![\wà-ÿ])/i.test(msg)) {
    return false;
  }

  if (alreadyReplied) return false;
  if (!looksLike) return false;

  // Risposta in base al tono
  const negative = /\b(male|pessim|non\s+(?:bene|ok)|brutt|delus|problema|fastid|dolor|scontent)\b/i.test(msg);
  const positive = /\b(bene|benissim|ottim|perfett|stupend|top|favolos|bellissim|tutto\s+(?:bene|ok)|a\s+posto)\b/i.test(msg);

  let resp = "Grazie per il feedback! ";
  if (positive) {
    const svcTxt = svc ? ` per la ${svc}` : "";
    const proTxt = pro ? ` con ${pro}` : "";
    resp = `Grazie! Ci fa davvero piacere${svcTxt}${proTxt} `;
  } else if (negative) {
    resp = "Mi dispiace. Vuoi dirmi cosa non è andato? Così possiamo migliorare.";
  }

  await reply(client, chatId, resp, {
    noFooter: true
  });

  // marca come risposta al feedback (evita che i prossimi "ok" vengano catturati)
  __markReviewReplied(chatId);
  return true;
}

/**
 * Un solo ciclo per tutti i messaggi automatici: sceglie le prenotazioni, invia, e segna
 * "inviato" solo se l'invio e' andato a buon fine. Il segno sta nel database.
 */
async function notifyDue(sendFn, { due, flag, message, batchLimit, label, onSent = null }) {
  if (typeof sendFn !== "function") throw new Error(`${label}: sendFn mancante`);
  const now = Date.now();
  if (!withinSendingHours(now)) return 0;
  let sent = 0;
  for (const booking of loadBookings().slice()) {
    if (sent >= batchLimit) break;
    if (!booking || booking[flag] || /cancel|annull|no_show|pending|attesa/i.test(String(booking.status || ""))) continue;
    if (!due(booking, now)) continue;
    const recipient = normalizeRecipientId(booking);
    if (!recipient) continue;
    try {
      if (!(await sendFn(recipient, message(booking, new Date(now))))) continue; // non consegnato: si riprova
      onSent?.(recipient, booking);
      if (await updateBookingByEventId(booking.eventId, { [flag]: true, [`${flag}At`]: new Date(now).toISOString() })) sent++;
      else booking[flag] = true;
    } catch (error) {
      log("warn", `[${label}] invio fallito`, { code: error?.code || "unknown" });
    }
  }
  return sent;
}

const createdAt = booking => Date.parse(booking.createdAt || "");

/** Promemoria del giorno prima, recuperato anche se il PC era spento. */
function remind24hTick(sendFn, { batchLimit = 120 } = {}) {
  return notifyDue(sendFn, {
    label: "remind24hTick", flag: "reminder24hSent", batchLimit, message: buildReminderMessage,
    due: (b, now) => dueForReminder(Date.parse(b.startTime), now, { createdMs: createdAt(b) }),
  });
}

function confirmAppointmentsTick(sendFn, { leadMinutes = 180, windowMinutes = 15, batchLimit = 20 } = {}) {
  return notifyDue(sendFn, {
    label: "confirmAppointmentsTick", flag: "confirmAsked", batchLimit, message: buildReminderMessage,
    due: (b, now) => dueForConfirmation(Date.parse(b.startTime), now, { leadMinutes, windowMinutes, createdMs: createdAt(b) }),
  });
}

function reviewFollowupsTick(sendFn, { windowMinutes, lookbackDays = 3, minAfterEndMinutes = 15, batchLimit = 20 } = {}) {
  return notifyDue(sendFn, {
    label: "reviewFollowupsTick", flag: "reviewAsked", batchLimit, message: buildReviewMessage,
    due: (b, now) => dueForReview(Date.parse(b.endTime || "") || Date.parse(b.startTime) + (Number(b.durationMin) || 0) * 60_000,
      now, { windowMinutes, lookbackDays, minAfterEndMinutes }),
    onSent: (to, b) => { try { __rememberReviewPrompt(to, b); } catch { } },
  });
}




function __cap(s) {
  const t = String(s || "");
  return t ? (t[0].toUpperCase() + t.slice(1)) : "";
}

function startReviewFollowupsLoop(client, opts = {}) {
  const {
    intervalMinutes = 30,
    lookbackDays = 3,
    minAfterEndMinutes = 15,
    batchLimit = 20,
    alignToHalfHour = true,
    isSuspended = () => false
  } = opts;

  if (!Number.isFinite(intervalMinutes) || intervalMinutes <= 0) {
    throw new Error('intervalMinutes non valido per review loop');
  }
  const sendFn = (to, msg) => safeSend(client, to, msg, {
    noFooter: true
  });

  // Calculate delay to align to next :00 or :30 if requested
  const getAlignmentDelay = () => {
    if (!alignToHalfHour) return 0;

    const now = new Date();
    const minutes = now.getMinutes();
    const targetMinute = minutes < 30 ? 30 : 60;
    const delay = (targetMinute - minutes) * 60 * 1000 - now.getSeconds() * 1000;
    return delay > 0 ? delay : 0;
  };

  // Run immediately on startup
  log('info', '[REVIEW_LOOP] Starting review followups loop', {
    intervalMinutes,
    lookbackDays,
    minAfterEndMinutes,
    batchLimit,
    alignToHalfHour
  });

  // First run with alignment if requested
  const initialDelay = getAlignmentDelay();

  let timer = null;
  let busy = false;
  let stopped = false;
  const tick = async () => {
    if (busy || stopped || isSuspended()) return;
    busy = true;
    try {
      await reviewFollowupsTick(sendFn, { lookbackDays, minAfterEndMinutes, batchLimit });
    } catch (err) {
      log('error', '[REVIEW_LOOP] Error in reviewFollowupsTick', err?.message || err);
    } finally {
      busy = false;
    }
  };
  const initial = setTimeout(() => {
    if (stopped) return;
    void tick();
    timer = setInterval(() => void tick(), intervalMinutes * 60_000);
  }, initialDelay);

  log('info', `[REVIEW_LOOP] Will check every ${intervalMinutes} minutes (first run in ${Math.round(initialDelay / 1000)}s)`);
  return () => {
    stopped = true;
    clearTimeout(initial);
    if (timer) clearInterval(timer);
  };
}

  return { __rememberReviewPrompt, __markReviewReplied, maybeHandleReviewReply, reviewFollowupsTick, remind24hTick, confirmAppointmentsTick, __cap, startReviewFollowupsLoop };
}
