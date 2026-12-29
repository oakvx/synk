/** Regole pure dei promemoria. Le funzioni non leggono orologio ne' database. */
const HOUR = 3_600_000;
/** Mai messaggi automatici di notte: fra le 21 e le 8 (ora del salone) si aspetta il mattino. */
export function withinSendingHours(now, { fromHour = 8, toHour = 21 } = {}) {
  const hour = new Date(now).getHours();
  return hour >= fromHour && hour < toHour;
}

/**
 * Promemoria del giorno prima. La finestra resta aperta finche' ha senso, cosi' se il PC era
 * spento all'ora giusta parte appena torna acceso. Chi ha prenotato da poco non lo riceve.
 */
export function dueForReminder(startMs, now, { createdMs = null, leadHours = 24, minHours = 5, freshHours = 6 } = {}) {
  if (![startMs, now].every(Number.isFinite)) return false;
  const left = startMs - now;
  if (left > leadHours * HOUR || left < minHours * HOUR) return false;
  return !(Number.isFinite(createdMs) && now - createdMs < freshHours * HOUR);
}

/** Promemoria breve: da `leadMinutes` prima fino a mezz'ora prima, una volta sola. */
export function dueForConfirmation(startMs, now, { leadMinutes = 180, windowMinutes = 15, minMinutes = 30, createdMs = null } = {}) {
  if (![startMs, now, leadMinutes, windowMinutes].every(Number.isFinite)) return false;
  if (leadMinutes < 0 || windowMinutes < 0) return false;
  if (Number.isFinite(createdMs) && now - createdMs < HOUR) return false;
  const minutes = (startMs - now) / 60_000;
  return minutes >= Math.min(minMinutes, leadMinutes) && minutes <= leadMinutes + windowMinutes;
}

/** Trigger a review only after treatment and within the chosen lookback. */
export function dueForReview(endMs, now, { lookbackDays = 3, minAfterEndMinutes = 15, windowMinutes } = {}) {
  if (![endMs, now, lookbackDays, minAfterEndMinutes].every(Number.isFinite)) return false;
  const lookbackMinutes = windowMinutes ?? lookbackDays * 24 * 60;
  if (!Number.isFinite(lookbackMinutes) || lookbackMinutes <= 0 || minAfterEndMinutes < 0) return false;
  const elapsedMinutes = (now - endMs) / 60_000;
  return elapsedMinutes >= minAfterEndMinutes && elapsedMinutes <= lookbackMinutes;
}
