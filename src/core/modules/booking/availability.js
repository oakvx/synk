import { freeStarts, hhmm, isOff, mergeIntervals, openIntervals, subtractInterval } from '../../util/slots.js';
/**
 * booking/availability: extracted from the booking orchestrator.
 * Dependencies are supplied by the compatibility facade (src/core/util.js).
 * Keep domain logic here; new callers should import from the facade until the
 * migration to explicit services is complete.
 */
export function createModule(dependencies, shared) {
  const {
    GCAL,
    __dbAllPros,
    atNoon,
    cfgClosedDay,
    cfgServiceDuration,
    compareHHMM,
    config,
    getHoldIntervalsForDay,
    getServiceDurationForPro,
    loadBookings,
    log,
    proEmailByName,
    proNameByEmail,
    proShort,
    timeToMinutes,
  } = dependencies;

function nextOpenDay(fromDate) {
  const d = new Date(fromDate);
  for (let i = 0; i < 14; i++) {
    if (!cfgClosedDay(d)) return atNoon(d);
    d.setDate(d.getDate() + 1);
  }
  return atNoon(fromDate);
}

/** Impegni dell'operatrice in quel giorno: appuntamenti in PostgreSQL e slot in trattativa. */
function getBusyIntervalsForDay(day, email, { ignoreChatId = null, ignoreAppointmentId = null } = {}) {
  const date = day instanceof Date ? day : new Date(day);
  const from = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const to = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
  // Senza database la giornata e' piena: meglio nessun orario che un orario finto.
  if (!shared.__bookingsDBOk) return [[from, to]];
  const wanted = String(email || "").trim().toLowerCase();
  const booked = loadBookings()
    .filter((b) => b && String(b.professionalEmail || "").toLowerCase() === wanted &&
      !/cancel|annull|deleted|no_show/i.test(String(b.status || "")) &&
      !(ignoreAppointmentId && b.appointmentId === ignoreAppointmentId))
    .map((b) => {
      const start = Date.parse(b.startTime);
      const end = Date.parse(b.endTime || "");
      return [start, end > start ? end : start + (Number(b.durationMin) || 30) * 60_000];
    })
    .filter(([start, end]) => start < to && end > from);
  return mergeIntervals([...booked, ...getHoldIntervalsForDay(date, wanted, { ignoreChatId })]);
}

/**
 * Orari liberi di un giorno. Un orario e' libero solo se lo sono insieme il salone,
 * l'operatrice in PostgreSQL e i calendari Google (il suo e quello del salone).
 * wantDetail: [{ time, pros: [{ email, name }] }]; altrimenti ["09:00", ...].
 */
async function fetchSlots({ service = null, day, duration = null, professional = null, wantDetail = false, ignoreBooking = null }) {
  const date = day instanceof Date ? day : new Date(day);
  if (Number.isNaN(date.getTime()) || cfgClosedDay(date)) return [];
  const open = openIntervals(config, date);
  if (!open.length) return [];

  const chosen = professional ? (professional.includes("@") ? professional : proEmailByName(professional)) : null;
  if (professional && !chosen) return [];
  const configured = config.services?.[service]?.professionals;
  const pros = (chosen ? [chosen] : configured?.length ? configured : __dbAllPros().map((p) => p.email))
    .filter((email) => email && !isOff(config.unavailability?.[email], date));
  if (!pros.length) return [];

  // Il calendario del salone vale per tutte: chiusure straordinarie, corsi, manutenzione.
  const salonCalendar = process.env.CALENDAR_ID || null;
  const google = await GCAL.busyByCalendar(date, [...pros, salonCalendar]);
  const own = ignoreBooking ? [Date.parse(ignoreBooking.startTime), Date.parse(ignoreBooking.endTime)] : null;
  const stepMin = Math.min(120, Math.max(5, Number(process.env.SLOT_STEP_MINUTES) || 30));
  // Una durata diversa da quella di listino e' un blocco gia' deciso (piu' trattamenti insieme).
  const generic = service ? [cfgServiceDuration(service), getServiceDurationForPro(service, null)] : [];
  const fixed = Number(duration) > 0 && !generic.includes(Number(duration)) ? Number(duration) : null;

  const byTime = new Map();
  for (const email of pros) {
    let external = [...(google.get(email) || []), ...(google.get(salonCalendar) || [])];
    if (own) external = subtractInterval(external, own);
    const busy = [...external, ...getBusyIntervalsForDay(date, email, { ignoreAppointmentId: ignoreBooking?.appointmentId })];
    const durationMin = fixed || (service ? getServiceDurationForPro(service, email) : 30);
    for (const start of freeStarts({ open, busy, durationMin, stepMin, notBefore: Date.now() })) {
      const time = hhmm(start);
      if (!byTime.has(time)) byTime.set(time, []);
      byTime.get(time).push({ email, name: (proNameByEmail(email) || "").trim() || "-" });
    }
  }
  const times = [...byTime.keys()].sort(compareHHMM);
  return wantDetail ? times.map((time) => ({ time, pros: byTime.get(time) })) : times;
}

function filterSlotsByWindow(slots, windowPair) {
  const list = Array.isArray(slots) ? slots : [];
  const w =
    Array.isArray(windowPair) && windowPair.length === 2 ? windowPair : null;
  if (!w) return list.slice();
  const from = timeToMinutes(w[0]);
  const to = timeToMinutes(w[1]);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return list.slice();
  return list
    .filter((h) => {
      const m = timeToMinutes(h);
      return Number.isFinite(m) && m >= from && m <= to;
    })
    .sort(compareHHMM);
}

function getDaypartBoundaries() {
  const def = {
    mattina: ["09:00", "12:30"],
    pomeriggio: ["14:00", "17:30"],
    sera: ["17:30", "20:30"],
  };
  try {
    if (config && config.dayparts) {
      const d = config.dayparts;
      const pick2 = (keys, fb) => {
        for (const k of keys) {
          if (Array.isArray(d[k]) && d[k].length === 2) return d[k];
        }
        return fb;
      };
      return {
        mattina: pick2(["mattina", "morning"], def.mattina),
        pomeriggio: pick2(["pomeriggio", "afternoon"], def.pomeriggio),
        sera: pick2(["sera", "evening"], def.sera),
      };
    }
  } catch (err) {
    log("warn", "[CATCH] Errore ignorato", {
      error: String(err)
    }); //  FIX Bug #17
  }
  return def;
}

function groupSlotsByDaypart(slots) {
  const list = Array.isArray(slots) ? slots.slice().sort(compareHHMM) : [];
  const dp = getDaypartBoundaries();
  return {
    mattina: filterSlotsByWindow(list, dp.mattina),
    pomeriggio: filterSlotsByWindow(list, dp.pomeriggio),
    sera: filterSlotsByWindow(list, dp.sera),
  };
}

function normalizeSlotsDetail(raw) {
  const list = Array.isArray(raw) ?
    raw :
    Array.isArray(raw?.slots) ?
      raw.slots :
      Array.isArray(raw?.times) ?
        raw.times : [];

  const toHHMM = (v) => {
    if (!v) return null;

    if (v instanceof Date) {
      const hh = String(v.getHours()).padStart(2, "0");
      const mm = String(v.getMinutes()).padStart(2, "0");
      return `${hh}:${mm}`;
    }

    const s = String(v).trim();
    const m = s.match(/(\d{1,2})\s*[:.]\s*(\d{1,2})/);
    if (!m) return null;

    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;

    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  };

  const normPro = (p) => {
    if (!p) return null;

    // stringa: può essere email oppure nome
    if (typeof p === "string") {
      const s = String(p).trim();
      if (!s) return null;
      if (s.includes("@")) {
        const nice = (typeof proNameByEmail === "function" ? proNameByEmail(s) : "") || "";
        return {
          name: nice || "-",
          email: s
        };
      }
      return {
        name: s,
        email: ""
      };
    }

    if (typeof p !== "object") return null;

    const email = String(p.email || p.mail || p.id || p.value || "").trim();
    const rawName = String(p.name || p.displayName || p.fullName || p.label || p.title || "").trim();

    // Evita che il nome visualizzato sia un'email
    let name = rawName;
    if (!name || name.includes("@")) {
      const nice = email && (typeof proNameByEmail === "function" ? proNameByEmail(email) : "");
      name = String(nice || "").trim();
    }

    if (!name && !email) return null;
    return {
      name: name || "-",
      email: email || null
    };
  };

  const byTime = new Map(); // "HH:MM" -> {time, pros:[]}

  const add = (time, pros) => {
    if (!time) return;
    const cur = byTime.get(time) || {
      time,
      pros: []
    };

    if (Array.isArray(pros) && pros.length) {
      const seen = new Set(
        cur.pros.map((x) => String(x.email || x.name || "").toLowerCase())
      );
      for (const p of pros) {
        const key = String(p.email || p.name || "").toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        cur.pros.push(p);
      }
    }

    byTime.set(time, cur);
  };

  for (const item of list) {
    if (typeof item === "string") {
      add(toHHMM(item), []);
      continue;
    }
    if (item && typeof item === "object") {
      const time = toHHMM(
        item.time ?? item.hhmm ?? item.startTime ?? item.start ?? item.slot
      );
      let pros = item.pros ?? item.professionals ?? item.availablePros ?? [];
      if (!Array.isArray(pros)) pros = [];
      pros = pros.map(normPro).filter((p) => p && p.name);
      add(time, pros);
    }
  }

  return Array.from(byTime.values()).sort((a, b) =>
    a.time.localeCompare(b.time)
  );
}

function normalizePro(p) {
  if (!p) return {
    name: "",
    email: ""
  };
  if (typeof p === "string") {
    if (p.includes("@")) {
      // prova a risolvere il nome leggibile se disponibile
      const nice =
        (typeof proNameByEmail === "function" ? proNameByEmail(p) : "") || p;
      return {
        name: nice,
        email: p
      };
    }
    return {
      name: p,
      email: ""
    };
  }
  const email = String(p.email || "").trim();
  const name =
    String(p.name || "").trim() ||
    (email && typeof proNameByEmail === "function" ?
      proNameByEmail(email) :
      "") ||
    email;
  return {
    name,
    email
  };
}

function labelProsForSlot(item) {
  try {
    const pros = Array.isArray(item?.pros) ? item.pros : [];
    if (!pros.length) return "";
    const names = pros.map((p) => {
      const raw = String(p?.name || p?.email || "").trim();
      const nice =
        raw.includes("@") ?
          ((typeof proNameByEmail === "function" ? proNameByEmail(raw) : "") || "").trim() :
          raw;
      return proShort(nice || "-");
    });
    if (names.length <= 2) return names.filter(Boolean).join(", ");
    const head = names.slice(0, 2).filter(Boolean).join(", ");
    return `${head} +${names.length - 2}`;
  } catch {
    return "";
  }
}

function parseDurationEnv({
  msVar = "OLLAMA_KEEP_ALIVE_MS",
  anyVar = "OLLAMA_KEEP_ALIVE",
  def = "5m",
} = {}) {
  const raw = (process.env[anyVar] ?? process.env[msVar] ?? "")
    .toString()
    .trim();
  if (!raw) return def; // default
  if (/^\d+$/.test(raw)) return `${raw}ms`; // numero nudo -> millisecondi
  if (/^\d+\s*(ns|us|µs|ms|s|m|h)$/i.test(raw)) return raw; // già con unità
  log("warn", `[OLLAMA] durata non valida "${raw}", uso default ${def}`);
  return def;
}

function formatBusinessHours(businessHours) {
  if (!businessHours || Object.keys(businessHours).length === 0) {
    return null;
  }

  const dayNames = {
    1: "Lunedì",
    2: "Martedì",
    3: "Mercoledì",
    4: "Giovedì",
    5: "Venerdì",
    6: "Sabato",
    7: "Domenica"
  };

  // Raggruppa giorni con gli stessi orari
  const schedule = [];
  let currentGroup = null;

  for (let day = 1; day <= 7; day++) {
    const hours = businessHours[day];
    const spans = [];
    for (let i = 0; hours && i + 1 < hours.length; i += 2) spans.push(`${hours[i]}-${hours[i + 1]}`);
    const hoursStr = spans.join(" e ") || "chiuso";

    if (!currentGroup || currentGroup.hours !== hoursStr) {
      if (currentGroup) {
        schedule.push(currentGroup);
      }
      currentGroup = {
        startDay: day,
        endDay: day,
        hours: hoursStr
      };
    } else {
      currentGroup.endDay = day;
    }
  }

  if (currentGroup) {
    schedule.push(currentGroup);
  }

  // Formatta il testo finale
  return schedule.map(group => {
    const dayRange = group.startDay === group.endDay ?
      dayNames[group.startDay] :
      `${dayNames[group.startDay]}-${dayNames[group.endDay].toLowerCase()}`;
    return `${dayRange}: ${group.hours}`;
  }).join('\n');
}

  return { nextOpenDay, getBusyIntervalsForDay, fetchSlots, filterSlotsByWindow, getDaypartBoundaries, groupSlotsByDaypart, normalizeSlotsDetail, normalizePro, labelProsForSlot, parseDurationEnv, formatBusinessHours };
}
