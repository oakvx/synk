/**
 * Cosa vuole la cliente quando non sta prenotando: disdire, spostare, sapere orari
 * o indirizzo, parlare con una persona. Funzioni pure, un solo posto per le frasi.
 */
const fold = text => String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[’'`]/g, ' ').replace(/[^\p{L}\p{N}\s?]/gu, ' ').replace(/\s+/g, ' ').trim();

const APPOINTMENT = /\b(?:appunt\w*|prenotazion\w*|seduta|visita)\b/;
const CANCEL = /\b(?:dis+d(?:ire|ir\w*|ico|ici|ett[aeo]|etto)|an+ul+\w*|canc+el+\w*)\b/;
const MOVE = /\b(?:spost\w*|rimand\w*|rinvi\w*|posticip\w*|anticipar\w*|anticipo|anticipiamo|riprogramm\w*|slitt\w*)\b/;
const CHANGE = /\b(?:modific\w*|cambi(?:a|are|o|amo)?)\b/;
const NOT_WANTED = /\bnon (?:voglio|vorrei|devo|intendo|serve) (?:piu )?(?:disd|annull|cancell|spost|modific|cambi)/;
const CANNOT_COME = new RegExp('\\bnon (?:posso|riesco|potro|potrei|riusciro|riusciamo|ce la faccio|faccio in tempo)' +
  '(?: (?:piu|proprio|a|ad|per|oggi|domani)){0,3} (?:venire|esserci|passare|arrivare|presentarmi)\\b' +
  '|\\bnon (?:vengo|verro|ci saro|saro presente)\\b|\\b(?:ho|ho avuto|e successo|mi e capitato) un (?:imprevisto|contrattempo|problema)\\b' +
  '|\\b(?:devo lavorare|ho un turno)\\b');
const BOOKING = /\b(?:prenot(?:are|o|a|erei|iamo)|fissare|prendere (?:un )?appunt\w*|(?:un|nuovo|altro) appunt\w*)\b/;

/** 'cancel' | 'move' | 'cannot_come' | null. `inFlow`: a meta' di una prenotazione serve una frase esplicita. */
export function detectAppointmentIntent(text, { inFlow = false } = {}) {
  const s = fold(text);
  if (!s || NOT_WANTED.test(s) || /\b(?:dat[io] personal\w*|miei dat[io]|dati|cronologia)\b/.test(s)) return null;
  const mentions = APPOINTMENT.test(s);
  if (CANCEL.test(s)) {
    if (mentions || /\bdisd/.test(s)) return 'cancel';
    // "annulla", "vorrei annullare", "annulla quello di domani"
    if (!inFlow && s.split(' ').length <= 8) return 'cancel';
    return null;
  }
  if (MOVE.test(s) && !/\bgrazie in anticipo\b/.test(s)) return !inFlow || mentions ? 'move' : null;
  if (CHANGE.test(s) && (/^(?:\/)?modific\w*$/.test(s) || mentions ||
      (!inFlow && /\b(?:giorno|data|orario|ora|quello|quella)\b/.test(s)))) return inFlow && !mentions ? null : 'move';
  if (!inFlow && CANNOT_COME.test(s) && !BOOKING.test(s)) return 'cannot_come';
  return null;
}

export function wantsHuman(text) {
  const s = fold(text);
  return /\b(?:parl\w*|scriver\w*|sentir\w*|contatt\w*)\b.{0,25}\b(?:persona|qualcuno|umano|operator\w*|titolare|responsabile|proprietari\w*|ragazz\w*)\b/.test(s) ||
    /\b(?:persona|operator\w*|umano) (?:vera|vero|reale|in carne)\b/.test(s) ||
    /\b(?:voglio|vorrei|passami|mi passi|mi passate) (?:una persona|un operator\w*|un umano|il titolare|la titolare)\b/.test(s) ||
    /^(?:operatore|assistenza|umano|persona)$/.test(s);
}

export function asksAddress(text) {
  const s = fold(text);
  return /\b(?:indirizzo|dove (?:siete|sei|vi trov\w*|si trova|state|avete il)|come (?:vi raggiungo|arrivo|ci arrivo)|in che via|google maps)\b/.test(s);
}

export function asksHours(text, { inFlow = false } = {}) {
  const s = fold(text);
  // a meta' prenotazione "orario" vuol dire "cambiamo l'orario", non "quando aprite?"
  if (inFlow && /^(?:l )?orari[oa]?$/.test(s)) return false;
  if (BOOKING.test(s) || /\b(?:posto|post[io] liber\w*|disponibil\w*|buco)\b/.test(s)) return false;
  return /\b(?:orari\w*|ore)\b.{0,15}\b(?:fate|avete|apertur\w*|chiusur\w*|salone|negozio)\b/.test(s) ||
    /\b(?:a che ora|quando|fino a che ora|fino a quando) (?:siete |state )?(?:apr\w*|chiud\w*|apert\w*|chius\w*)\b/.test(s) ||
    /\b(?:siete|sarete|e|sei) (?:sempre )?(?:apert[ioae]|chius[ioae])\b/.test(s) || /^(?:orari|orario)\??$/.test(s) ||
    /\b(?:aprite|chiudete)\b/.test(s);
}

/** "cambia orario" -> 'time', "cambia giorno" -> 'day', altrimenti null. */
export function changeTarget(text) {
  const s = fold(text);
  if (/\b(?:orario|ora|ore)\b/.test(s)) return 'time';
  return /\b(?:giorno|data)\b/.test(s) ? 'day' : null;
}

/** "il prima possibile", "la prima disponibile", "appena avete posto". */
export function wantsFirstAvailable(text) {
  const s = fold(text);
  return /\b(?:prima|appena) possibile\b/.test(s) || /\bal piu presto\b/.test(s) ||
    /\bprim[oa] (?:(?:orario|posto|slot|data|giorno|appuntamento|buco) )?(?:disponibil\w*|liber\w*|util\w*)\b/.test(s) ||
    /\bappena (?:avete|hai|c e) (?:un )?(?:posto|buco)\b/.test(s);
}

/** "che appuntamenti ho?", "quando ho l'appuntamento?", "i miei appuntamenti". */
export function asksOwnAppointments(text) {
  const s = fold(text);
  if (!APPOINTMENT.test(s) || CANCEL.test(s) || MOVE.test(s) || CHANGE.test(s) || BOOKING.test(s)) return false;
  return /\b(?:che|quali|quando|quanti|a che ora|mi ricordi|ricordami)\b.*\b(?:ho|avevo|abbiamo|e|sono)\b/.test(s) ||
    /\b(?:il mio|i miei|la mia|le mie) (?:appunt|prenotaz)/.test(s) || /\bho (?:gia )?(?:degli |un |una )?(?:appunt|prenotaz)/.test(s);
}

/** Richiesta per piu' persone insieme. */
export function forSeveralPeople(text) {
  const s = fold(text);
  return /\bper me e\b/.test(s) || /\bio e (?:mi[ao]|un|una|il|la)\b/.test(s) || /\b(?:noi|per) (?:due|tre|2|3)(?: persone)?\b/.test(s) || /\bsiamo in (?:due|tre|2|3)\b/.test(s);
}
