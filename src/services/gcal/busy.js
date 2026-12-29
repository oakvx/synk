/**
 * Impegni di Google Calendar per gli orari proposti su WhatsApp. Se Google non risponde
 * o un calendario non e' leggibile NON si presume che sia libero: errore CALENDAR_UNAVAILABLE.
 */
const TTL = 45_000;

export function createBusyReader({ getCalendarClient, now = () => Date.now() }) {
  const cache = new Map();
  /** Map calendarId -> [[inizio, fine], ...] per il giorno locale indicato. */
  async function busyByCalendar(day, calendarIds, { fresh = false } = {}) {
    const ids = [...new Set(calendarIds.filter(Boolean))].sort();
    if (!ids.length) return new Map();
    const from = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    const to = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
    const key = `${from.getTime()}|${ids.join('|')}`;
    const hit = cache.get(key);
    if (!fresh && hit && now() - hit.at < TTL) return hit.value;
    try {
      const calendar = await getCalendarClient();
      const response = await calendar.freebusy.query({ requestBody: {
        timeMin: from.toISOString(), timeMax: to.toISOString(), items: ids.map(id => ({ id })) } });
      const value = new Map(ids.map(id => {
        const entry = response?.data?.calendars?.[id];
        if (!entry || entry.errors?.length || !Array.isArray(entry.busy)) throw new Error('calendar_unreadable');
        return [id, entry.busy.map(slot => {
          const span = [Date.parse(slot.start), Date.parse(slot.end)];
          if (!(span[1] > span[0])) throw new Error('calendar_invalid_interval');
          return span;
        })];
      }));
      if (cache.size > 200) cache.clear();
      cache.set(key, { at: now(), value });
      return value;
    } catch (cause) {
      throw Object.assign(new Error('Agenda Google non verificabile', { cause }), { code: 'CALENDAR_UNAVAILABLE' });
    }
  }
  return { busyByCalendar, clear: () => cache.clear() };
}
