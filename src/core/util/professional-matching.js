/** Name matching and free-text selection for salon professionals and bookings. */
import { simpleNorm } from "./text-utils.js";
import { isTypoClose } from "./fuzzy-matching.js";

const _n = (value) => simpleNorm(String(value || "")).trim();
const _tok = (value) => _n(value).split(/\s+/).filter(Boolean);

// Le persone di cui si parla, non quelle a cui si chiede: "sono Giulia Rossi", "per mia figlia Marta".
const ABOUT_CLIENT = /\b(?:sono|mi chiamo|a nome(?: di)?|nome|(?:per |con |e )?(?:mi[ao]|mie|miei) \p{L}+)\s+\p{L}+(?:\s+\p{L}+)?/gu;
const ASK_BEFORE = '(?:con|da|dal|dalla|preferi\\p{L}*|vorrei|voglio|meglio|solo)\\s+(?:la\\s+|il\\s+|l )?';
const ASK_AFTER = '\\s+(?:ha|e|c|lavora|riesce|puo|sarebbe|libera|libero|disponibile)(?!\\p{L})';
// Parole che accompagnano il nome senza farne un nome e cognome
const FILLER = new Set(['si', 'ok', 'grazie', 'per', 'favore', 'la', 'il', 'con', 'da', 'preferisco', 'meglio', 'sempre', 'anche', 'va', 'bene', 'allora', 'pure']);

const escapeRe = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (text, body) => new RegExp(`(?<!\\p{L})${body}(?!\\p{L})`, 'u').test(text);

/**
 * L'operatrice richiesta in una frase libera, o null. Regole, dalla piu' certa:
 * nome e cognome; nome o cognome dopo "con/da/preferisco"; il solo nome, se il messaggio non e'
 * a sua volta un nome e cognome (una cliente puo' chiamarsi come chi lavora in salone).
 * Refusi: solo sul nome proprio dopo "con", una lettera. "Venerdi" non e' "Verdi".
 */
export function matchProFromFreeText(raw, list) {
  const text = _tok(String(raw || '').replace(/['’]/g, ' ')).join(' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const pros = (list || []).filter(p => _n(p?.name)).map(p => {
    const tokens = _tok(p.name);
    return { p, full: tokens.join(' '), first: tokens[0], last: tokens.length > 1 ? tokens.at(-1) : null };
  });
  if (!text || !pros.length) return null;
  const only = hits => (new Set(hits.map(h => h.p)).size === 1 ? hits[0].p : null);

  const full = pros.filter(x => x.full.includes(' ') && has(text, escapeRe(x.full)));
  if (full.length) return only(full);

  const request = text.replace(ABOUT_CLIENT, ' ').replace(/\s+/g, ' ').trim();
  const asked = pros.filter(x => [x.first, x.last].filter(n => n?.length >= 3)
    .some(n => has(request, ASK_BEFORE + escapeRe(n)) || has(request, escapeRe(n) + ASK_AFTER)));
  if (asked.length) return only(asked);

  const words = request.split(' ');
  const named = pros.filter(x => x.first.length >= 3 && words.includes(x.first));
  if (named.length) {
    const others = words.filter(word => word !== named[0].first && !FILLER.has(word));
    // "Marta Neri", "Giulia Maria Rossi": e' la cliente che si presenta
    const personName = words.length <= 3 && others.length > 0 && others.every(word => /^\p{L}+$/u.test(word));
    return personName ? null : only(named);
  }

  const cued = [...request.matchAll(/(?<!\p{L})(?:con|preferisco)\s+(?:la\s+|il\s+)?(\p{L}{4,})/gu)].map(m => m[1]);
  return only(pros.filter(x => x.first.length >= 4 && cued.some(word => isTypoClose(word, x.first, 1))));
}

/**
 * Permette di selezionare una prenotazione scrivendo testo libero
 * Esempi:
 * - "ceretta"
 * - "ceretta sopracciglia alle 09:00"
 * - "semipermanente 12.30"
 */
export function pickBookingIndexFromFreeText(raw, list) {
  const s = _n(raw);
  if (!s) return NaN;

  // time -> minutes (se presente)
  let wantMin = null;
  const tm = s.match(/\b([01]?\d|2[0-3])(?:[:\. ]([0-5]\d))\b/);
  if (tm) {
    wantMin = Number(tm[1]) * 60 + Number(tm[2] || "0");
  } else {
    const hm = s.match(/\b(?:alle|ore)\s*([01]?\d|2[0-3])\b/);
    if (hm) wantMin = Number(hm[1]) * 60;
  }

  // query "servizio" (ripulisci numeri/orari)
  const q = _n(
    s
      .replace(/\b([01]?\d|2[0-3])(?:[:\.][0-5]\d)?\b/g, " ")
      .replace(/\b(alle|ore)\b/g, " ")
  ).trim();

  const qToks = _tok(q).filter((t) => t && t.length >= 3);
  if (!qToks.length) return NaN;

  const getSvc = (b) => _n(b?.service || b?.serviceName || b?.title || "");
  const getStart = (b) => {
    const raw = (b && (b.startTime ?? b.start ?? b.datetime ?? b.date ?? b.when)) ?? null;
    if (!raw) return null;
    if (raw instanceof Date) return raw;
    if (typeof raw === "number" && Number.isFinite(raw)) return new Date(raw);
    const dt = new Date(String(raw));
    return Number.isFinite(dt.getTime()) ? dt : null;
  };

  let best = {
    idx: -1,
    score: 0
  };
  let second = {
    idx: -1,
    score: 0
  };

  for (let i = 0; i < (list || []).length; i++) {
    const b = list[i];
    const svc = getSvc(b);
    if (!svc) continue;

    let score = 0;

    // 1) match diretto contains
    if (svc.includes(q) || q.includes(svc)) {
      score += 0.75;
    } else {
      // 2) overlap token
      const svcSet = new Set(_tok(svc));
      let hit = 0;
      for (const t of qToks)
        if (svcSet.has(t)) hit++;
      score += 0.65 * (hit / qToks.length);
    }

    // 3) bonus time
    if (wantMin != null) {
      const dt = getStart(b);
      if (dt) {
        const gotMin = dt.getHours() * 60 + dt.getMinutes();
        const diff = Math.abs(gotMin - wantMin);
        if (diff <= 10) score += 0.30;
        else if (diff <= 20) score += 0.22;
        else if (diff <= 30) score += 0.15;
        else if (diff <= 60) score += 0.08;
      }
    }

    // keep top2
    if (score > best.score) {
      second = best;
      best = {
        idx: i,
        score
      };
    } else if (score > second.score) {
      second = {
        idx: i,
        score
      };
    }
  }

  // soglie: deve essere abbastanza sicuro, e non troppo ambiguo
  if (best.idx >= 0 && best.score >= 0.55) {
    if (second.idx >= 0 && second.score >= 0.55 && Math.abs(best.score - second.score) < 0.10) {
      return NaN; // ambiguo: fai scegliere il numero
    }
    return best.idx;
  }
  return NaN;
}

export function pickBookingMatchFromFreeText(raw, list) {
  const idx = pickBookingIndexFromFreeText(raw, list);
  if (Number.isFinite(idx)) return {
    kind: "hit",
    idx
  };

  // Se non è un hit, proviamo a capire se è un caso "ambiguo" (es. più cerette nello stesso periodo)
  const s = _n(raw);
  if (!s) return null;

  const STOP = new Set([
    "alle",
    "ore",
    "il",
    "lo",
    "la",
    "i",
    "gli",
    "le",
    "un",
    "una",
    "uno",
    "di",
    "del",
    "della",
    "da",
    "con",
    "per",
    "a",
    "in",
    "su",
    "nel",
    "nella",
    "oggi",
    "domani",
    "ieri",
  ]);

  // query "servizio" (ripulisci numeri/orari)
  const q = _n(
    s
      .replace(/\b([01]?\d|2[0-3])(?:[:\.][0-5]\d)?\b/g, " ")
      .replace(/\b(alle|ore)\b/g, " ")
  ).trim();

  const qToks = _tok(q).filter(
    (t) => t && t.length >= 3 && !STOP.has(t) && !/^\d+$/.test(t)
  );
  if (!qToks.length) return null;

  const getSvc = (b) => _n(b?.service || b?.serviceName || b?.title || "");
  const getStart = (b) => {
    const raw =
      (b && (b.startTime ?? b.start ?? b.datetime ?? b.date ?? b.when)) ?? null;
    if (!raw) return null;
    if (raw instanceof Date) return raw;
    if (typeof raw === "number" && Number.isFinite(raw)) return new Date(raw);
    const dt = new Date(String(raw));
    return Number.isFinite(dt.getTime()) ? dt : null;
  };

  // time hint: "18:30" / "alle 18" / "18h"
  const pickTimeHint = () => {
    let m = s.match(/\b([01]?\d|2[0-3])\s*[:\.]\s*([0-5]\d)\b/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    m = s.match(/\b(?:alle|ore)\s*([01]?\d|2[0-3])\b/);
    if (m) return Number(m[1]) * 60;
    m = s.match(/\b([01]?\d|2[0-3])\s*h\b/);
    if (m) return Number(m[1]) * 60;
    return null;
  };
  const wantMin = pickTimeHint();

  const scored = [];
  for (let i = 0; i < (list || []).length; i++) {
    const b = list[i];
    const svc = getSvc(b);
    if (!svc) continue;

    let score = 0;

    // 1) match diretto contains
    if (svc.includes(q) || q.includes(svc)) {
      score += 0.75;
    } else {
      // 2) overlap token
      const svcSet = new Set(_tok(svc));
      let hit = 0;
      for (const t of qToks)
        if (svcSet.has(t)) hit++;
      score += 0.65 * (hit / qToks.length);
    }

    // 3) bonus time
    if (wantMin != null) {
      const dt = getStart(b);
      if (dt) {
        const gotMin = dt.getHours() * 60 + dt.getMinutes();
        const diff = Math.abs(gotMin - wantMin);
        if (diff <= 10) score += 0.30;
        else if (diff <= 20) score += 0.22;
        else if (diff <= 30) score += 0.15;
        else if (diff <= 60) score += 0.08;
      }
    }

    if (score > 0) scored.push({
      idx: i,
      score
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  const second = scored[1];

  // se i due migliori sono molto vicini, è ambiguo: mostriamo le candidate
  if (
    best &&
    best.score >= 0.55 &&
    second &&
    second.score >= 0.55 &&
    Math.abs(best.score - second.score) < 0.10
  ) {
    const top = scored
      .filter((x) => x.score >= 0.55 && Math.abs(x.score - best.score) < 0.10)
      .slice(0, 4);
    return {
      kind: "ambiguous",
      candidates: top.map((x) => x.idx)
    };
  }

  return null;
}
