import { fmtWeekdayDateLongIT } from './availability-format.js';

const firstName = booking => String(booking?.customerName || '').trim().split(/\s+/)[0] || '';
const hello = booking => `Ciao${firstName(booking) ? ` ${firstName(booking)}` : ''}`;
const service = booking => booking?.serviceLabel || booking?.service || booking?.serviceName || 'appuntamento';
const withWhom = booking => (booking?.professionalName ? ` con ${booking.professionalName}` : '');

/** "oggi alle 15:00", "domani alle 9:30", altrimenti "giovedi 7 gennaio alle 10:00". */
export function describeWhen(startTime, now = new Date()) {
  const date = new Date(startTime);
  if (Number.isNaN(date.getTime())) return '';
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(date) - midnight(now)) / 86_400_000);
  const day = days === 0 ? 'oggi' : days === 1 ? 'domani' : fmtWeekdayDateLongIT(date, { capitalizeWeekday: false });
  return `${day} alle ${time}`;
}

/** Promemoria del giorno prima e promemoria breve: stesso tono, stessa via d'uscita. */
export function buildReminderMessage(booking, now = new Date()) {
  return `${hello(booking)}, ti aspettiamo *${describeWhen(booking?.startTime, now)}* per ${service(booking)}${withWhom(booking)}.\n\n` +
    'Se devi spostare o disdire scrivimi qui.';
}
export const buildConfirmMessage = buildReminderMessage;

/** Create the follow-up message asking for a customer review. */
export function buildReviewMessage(booking) {
  // Il link e' specifico del salone; nessun indirizzo esterno incorporato nel codice.
  const rawLink = String(process.env.REVIEW_URL || '').trim();
  const link = /^https:\/\/[^\s]+$/i.test(rawLink) ? rawLink : '';
  return `${hello(booking)}, com'è andata${withWhom(booking)}? Se hai un minuto raccontacelo qui.` +
    (link ? `\n\nOppure lascia una recensione: ${link}` : '');
}
