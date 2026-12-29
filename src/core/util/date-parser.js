import { log } from './logger.js';
import { levenshtein } from './fuzzy-matching.js';

const __dateParsingInProgress = new Set();

const MONTHS = {
  gennaio: 0, gen: 0, febbraio: 1, feb: 1, marzo: 2, mar: 2, aprile: 3, apr: 3,
  maggio: 4, mag: 4, giugno: 5, giu: 5, luglio: 6, lug: 6, agosto: 7, ago: 7,
  settembre: 8, sett: 8, set: 8, ottobre: 9, ott: 9, novembre: 10, nov: 10, dicembre: 11, dic: 11,
};
const WEEKDAYS = {
  domenica: 0, dom: 0, lunedi: 1, lun: 1, martedi: 2, mar: 2, mercoledi: 3, mer: 3,
  giovedi: 4, gio: 4, venerdi: 5, ven: 5, sabato: 6, sab: 6,
};
const NUMBER_WORDS = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci',
  'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove',
  'venti', 'ventuno', 'ventidue', 'ventitre', 'ventiquattro', 'venticinque', 'ventisei', 'ventisette',
  'ventotto', 'ventinove', 'trenta', 'trentuno'];

const longestFirst = keys => Object.keys(keys).sort((a, b) => b.length - a.length).join('|');
const MONTH_RE = longestFirst(MONTHS);
// "mar 15" e' martedi 15, "15 mar" e' 15 marzo: davanti al numero l'abbreviazione vale come giorno.
const LEADING_MONTH_RE = MONTH_RE.split('|').filter(k => k !== 'mar').join('|');
const WEEKDAY_RE = longestFirst(WEEKDAYS);
const HOUR = '(?:[01]?\\d|2[0-3])';

const wordToNumber = word => {
  if (/^\d+$/.test(word)) return Number(word);
  if (word === 'un' || word === 'una') return 1;
  const n = NUMBER_WORDS.indexOf(word);
  return n < 0 ? null : n;
};

/** Minuscole, senza accenti, refusi dei giorni corretti, orari tolti: "alle 15" non e' il giorno 15. */
export function normalizeDateText(input) {
  let s = String(input ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[“”"'’`]/g, '').replace(/[?!,;()[\]{}<>]+/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/[a-z]{5,}/g, token => {
    if (WEEKDAYS[token] !== undefined || MONTHS[token] !== undefined) return token;
    return Object.keys(WEEKDAYS).find(day => day.length > 5 && Math.abs(day.length - token.length) <= 1 &&
      day[0] === token[0] && levenshtein(day, token) <= 1) || token;
  });
  return s
    .replace(new RegExp(`\\b(?:dalle|alle|verso le|verso|per le|dopo le|prima delle|entro le|ore|h)\\s*${HOUR}(?:\\s*(?:[:.,]|e)\\s*[0-5]\\d|\\s*\\/\\s*${HOUR}|\\s+e\\s+(?:mezza|un quarto))?(?=$|[^\\d/.:-]|[.](?:\\s|$))`, 'g'), ' ')
    .replace(new RegExp(`\\b${HOUR}\\s*:\\s*[0-5]\\d\\b`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:0?[1-9]|1[0-2])\\s*(?:am|pm)\\b`, 'g'), ' ')
    // 10.30 e 10.00 sono orari: nessun mese si chiama 0, 13 o piu'.
    .replace(new RegExp(`\\b${HOUR}\\.(?:00|1[3-9]|[2-5]\\d)\\b(?![./-]\\d)`, 'g'), ' ')
    .replace(/\s+/g, ' ').replace(/^[.: -]+|[.: -]+$/g, '').trim();
}

const at = (y, m, d) => {
  const date = new Date(y, m, d, 12, 0, 0, 0);
  return date.getFullYear() === y && date.getMonth() === m && date.getDate() === d ? date : null;
};
const fullYear = text => (text == null ? null : Number(text) < 100 ? 2000 + Number(text) : Number(text));

/** Giorno e mese scritti per esteso o in cifre: e' l'unica informazione certa, vince su tutto il resto. */
function explicitDate(s, today) {
  let y, m, d;
  let match = s.match(/\b(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})\b/);
  if (match) return at(Number(match[1]), Number(match[2]) - 1, Number(match[3]));

  if ((match = s.match(/\b(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}|\d{2}))?\b/)) ||
      // "15 12" vale solo se nel messaggio non c'e' altro
      (match = s.match(/^(?:il |data )?(\d{1,2}) (\d{1,2})(?: (\d{4}|\d{2}))?$/))) {
    [d, m, y] = [Number(match[1]), Number(match[2]) - 1, fullYear(match[3])];
  } else {
    const words = s.replace(new RegExp(`\\b(primo|${NUMBER_WORDS.slice(1).join('|')})(?= (?:di )?(?:${MONTH_RE})\\b)`, 'g'),
      word => (word === 'primo' ? '1' : String(wordToNumber(word))));
    if ((match = words.match(new RegExp(`\\b(\\d{1,2})\\s*[°º]?\\s*(?:di\\s+)?(${MONTH_RE})\\b(?:\\s+(\\d{4}))?`)))) {
      [d, m, y] = [Number(match[1]), MONTHS[match[2]], fullYear(match[3])];
    } else if ((match = words.match(new RegExp(`\\b(${LEADING_MONTH_RE})\\s+(\\d{1,2})\\b(?:\\s+(\\d{4}))?`)))) {
      [d, m, y] = [Number(match[2]), MONTHS[match[1]], fullYear(match[3])];
    } else return null;
  }
  if (y != null) return at(y, m, d);
  const date = at(today.getFullYear(), m, d) || at(today.getFullYear() + 1, m, d);
  return date && date < today ? at(date.getFullYear() + 1, m, d) : date;
}

/** Primo giorno del mese numero `day` da oggi in poi, eventualmente nel giorno della settimana richiesto. */
function nextMonthDay(day, today, weekday = null, months = 14) {
  if (day < 1 || day > 31) return null;
  for (let k = 0; k < months; k++) {
    const first = new Date(today.getFullYear(), today.getMonth() + k, 1);
    const date = at(first.getFullYear(), first.getMonth(), day);
    if (date && date >= today && (weekday == null || date.getDay() === weekday)) return date;
  }
  return null;
}

/** Giorno della settimana citato nel testo (0 = domenica), senza confondere "15 mar" con martedi. */
export function weekdayInText(input) {
  const s = normalizeDateText(input).replace(/\b\d{1,2}\s*mar\b/g, ' ');
  const match = s.match(new RegExp(`\\b(${WEEKDAY_RE})\\b`));
  return match ? WEEKDAYS[match[1]] : null;
}

/**
 * Data italiana, anche dentro una frase. Ordine: data scritta, oggi/domani, "tra N giorni",
 * giorno della settimana (con numero o "prossimo"), giorno del mese. Mezzogiorno locale oppure null.
 */
export function parseUnifiedDate(text, baseDate = new Date()) {
  if (text == null) return null;
  const s = normalizeDateText(text);
  if (!s) return null;
  const base = baseDate instanceof Date && !Number.isNaN(baseDate.getTime()) ? baseDate : new Date();
  const today = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const inDays = n => at(today.getFullYear(), today.getMonth(), today.getDate() + n) ||
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + n, 12);

  const written = explicitDate(s, today);
  if (written) return written;

  if (/\bdopo ?domani\b/.test(s)) return inDays(2);
  if (/\bdomani\b/.test(s)) return inDays(1);
  if (/\b(?:oggi|stamattina|stasera|stamani)\b/.test(s)) return inDays(0);

  let match = s.match(/\b(\d{1,2})\s*[°º]? (?:del |di )?(?:mese prossimo|prossimo mese)\b/);
  if (match) return at(new Date(today.getFullYear(), today.getMonth() + 1, 1).getFullYear(),
    (today.getMonth() + 1) % 12, Number(match[1]));

  match = s.match(/\b(?:tra|fra)\s+([a-z0-9]+)\s*(giorn[oi]|gg?|settiman[ae]|sett|mes[ei]|ann[oi])\b/);
  if (match) {
    const n = wordToNumber(match[1]);
    if (n != null) {
      if (match[2].startsWith('g')) return inDays(n);
      if (match[2].startsWith('sett')) return inDays(n * 7);
      const months = match[2].startsWith('a') ? n * 12 : n;
      return new Date(today.getFullYear(), today.getMonth() + months, today.getDate(), 12);
    }
  }

  // La settimana dopo questa, da lunedi: "venerdi prossimo" detto martedi e' quello della settimana dopo.
  const daysToNextMonday = ((8 - today.getDay()) % 7) || 7;
  const nextWeek = /\b(?:settimana prossima|prossima settimana|settimana dopo)\b/.test(s);
  match = s.match(new RegExp(`\\b(${WEEKDAY_RE})\\b(?:\\s+(?:il\\s+)?(\\d{1,2})\\b)?`));
  if (match) {
    const weekday = WEEKDAYS[match[1]];
    if (match[2]) return nextMonthDay(Number(match[2]), today, weekday) || nextMonthDay(Number(match[2]), today);
    const named = new RegExp(`\\bprossim[oa] ${match[1]}\\b|\\b${match[1]} prossim[oa]\\b`).test(s);
    if (nextWeek || named) return inDays(daysToNextMonday + (weekday + 6) % 7);
    return inDays(((weekday - today.getDay() + 7) % 7) || 7);
  }
  if (nextWeek) return inDays(daysToNextMonday);
  if (/\b(?:mese prossimo|prossimo mese)\b/.test(s)) return at(new Date(today.getFullYear(), today.getMonth() + 1, 1).getFullYear(), (today.getMonth() + 1) % 12, 1);

  match = s.match(/\b(?:il|giorno|per il|del)\s+(\d{1,2})\b/) || s.match(/^(\d{1,2})\s*[°º]?$/);
  return match ? nextMonthDay(Number(match[1]), today) : null;
}

/**
 * Il cliente ha scritto un giorno della settimana che non coincide con la data ("martedi 13 gennaio",
 * ma il 13 e' mercoledi)? Restituisce le due letture possibili, altrimenti null.
 */
export function findDateMismatch(text, baseDate = new Date()) {
  const weekday = weekdayInText(text);
  if (weekday == null) return null;
  const s = normalizeDateText(text);
  const today = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  let written = explicitDate(s, today);
  if (!written) {
    const day = s.match(new RegExp(`\\b(?:${WEEKDAY_RE})\\s+(?:il\\s+)?(\\d{1,2})\\b`));
    if (!day) return null;
    // "sabato 23": se un 23 vicino cade di sabato non c'e' nulla da chiedere.
    if (nextMonthDay(Number(day[1]), today, weekday, 2)) return null;
    written = nextMonthDay(Number(day[1]), today);
  }
  if (!written || written.getDay() === weekday) return null;
  const shift = ((weekday - written.getDay() + 10) % 7) - 3; // il giorno giusto piu' vicino, -3..+3
  const near = new Date(written.getFullYear(), written.getMonth(), written.getDate() + shift, 12);
  if (near < today) near.setDate(near.getDate() + 7);
  return { byDate: written, byWeekday: near };
}

/** "domani" scritto ieri sera vuol dire oggi: in un messaggio letto un altro giorno le parole diventano date. */
export function pinRelativeDays(text, sentAt, now = new Date()) {
  const sent = new Date(sentAt);
  if (Number.isNaN(sent.getTime()) || sent.toDateString() === new Date(now).toDateString()) return String(text ?? '');
  const date = days => { const day = new Date(sent.getFullYear(), sent.getMonth(), sent.getDate() + days); return `${day.getDate()}/${day.getMonth() + 1}/${day.getFullYear()}`; };
  return String(text ?? '').replace(/(?<![\p{L}])(oggi|stasera|stamattina|dopo\s?domani|domani)(?![\p{L}])/giu, word =>
    (/^dopo/i.test(word) ? date(2) : /^domani/i.test(word) ? date(1) : date(0)));
}

/** "sabato 10" con il 10 che non e' un sabato vicino: e' l'ora. Diventa "sabato alle 10". */
export function spellOutHour(text, baseDate = new Date()) {
  const raw = String(text ?? '');
  const weekday = weekdayInText(raw);
  const s = normalizeDateText(raw);
  const match = s.match(new RegExp(`\\b(?:${WEEKDAY_RE})\\s+(\\d{1,2})$`));
  if (weekday == null || !match || !/\d{1,2}[\s?.!]*$/.test(raw)) return raw;
  const n = Number(match[1]);
  const today = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  if (n < 8 || n > 20 || nextMonthDay(n, today, weekday, 2)) return raw;
  return raw.replace(/(\d{1,2})([\s?.!]*)$/, 'alle $1$2');
}

/**
 * Wrapper sicuro per prevenire loop
 */
export function safeParseDateWithLock(chatIdOrText, maybeText, maybeBaseDate) {
  // Supporta sia safeParseDateWithLock(chatId, text) che safeParseDateWithLock(text)
  const hasChatIdAndText =
    typeof maybeText !== "undefined" &&
    (typeof maybeText === "string" || typeof maybeText === "number");

  const chatKey = hasChatIdAndText ? String(chatIdOrText || "GLOBAL") : "GLOBAL";
  const text = hasChatIdAndText ? maybeText : chatIdOrText;
  const baseDate = hasChatIdAndText ? (maybeBaseDate || null) : (maybeText || null);

  // Previeni parsing ricorsivo per la stessa chat
  if (__dateParsingInProgress.has(chatKey)) {
    log("warn", "[DATE] Parsing già in corso, ignoro", {
      chatId: chatKey
    });
    return null;
  }

  try {
    __dateParsingInProgress.add(chatKey);
    return parseUnifiedDate(text, baseDate || undefined);
  } finally {
    __dateParsingInProgress.delete(chatKey);
  }
}
