/** Festivita' nazionali italiane, Pasquetta inclusa. Il salone puo' scegliere di lavorare comunque. */
const FIXED = Object.freeze({
  '01-01': 'Capodanno', '01-06': 'Epifania', '04-25': 'Festa della Liberazione', '05-01': 'Festa dei lavoratori',
  '06-02': 'Festa della Repubblica', '08-15': 'Ferragosto', '10-04': 'San Francesco', '11-01': 'Ognissanti',
  '12-08': 'Immacolata', '12-25': 'Natale', '12-26': 'Santo Stefano',
});

/** Algoritmo gregoriano anonimo: data della Pasqua. */
function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(Date.UTC(year, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1));
}

/** Nome della festa per una data AAAA-MM-GG, oppure null. */
export function italianHoliday(ymd) {
  const match = /^(\d{4})-(\d{2}-\d{2})$/.exec(String(ymd));
  if (!match) return null;
  const year = Number(match[1]);
  // San Francesco torna festa nazionale dal 2026 (legge 151/2025).
  if (match[2] === '10-04' && year < 2026) return null;
  if (FIXED[match[2]]) return FIXED[match[2]];
  const sunday = easter(year);
  if (ymd === sunday.toISOString().slice(0, 10)) return 'Pasqua';
  sunday.setUTCDate(sunday.getUTCDate() + 1);
  return ymd === sunday.toISOString().slice(0, 10) ? 'Lunedì dell’Angelo' : null;
}

/** Tutte le feste fra due anni inclusi, come elenco di date AAAA-MM-GG. */
export function italianHolidays(fromYear, toYear) {
  const days = [];
  for (let day = new Date(Date.UTC(fromYear, 0, 1)); day.getUTCFullYear() <= toYear; day.setUTCDate(day.getUTCDate() + 1)) {
    const ymd = day.toISOString().slice(0, 10);
    if (italianHoliday(ymd)) days.push(ymd);
  }
  return days;
}
