/**
 * Ogni persona deve condividere il suo Google Calendar con synk. Qui si controlla davvero, uno per uno:
 * si legge solo il permesso, mai gli impegni.
 */
const LEVELS = { owner: 'ok', writer: 'ok', reader: 'readonly', freeBusyReader: 'readonly' };

export async function checkCalendarAccess({ db, calendar, salonCalendarId = process.env.CALENDAR_ID, shareWith = null }) {
  const { rows } = await db.query(`SELECT p.professional_id,p.full_name,(SELECT pe.email FROM public.professional_emails pe
    WHERE pe.professional_id=p.professional_id ORDER BY pe.email LIMIT 1) AS email FROM public.professionals p WHERE p.is_active ORDER BY p.full_name LIMIT 60`);
  const levels = new Map();
  const level = async id => {
    if (!id) return 'missing';
    if (!levels.has(id)) {
      levels.set(id, calendar.events.list({ calendarId: id, maxResults: 1, singleEvents: true, fields: 'accessRole' })
        .then(({ data }) => LEVELS[data?.accessRole] || 'missing')
        .catch(error => ([403, 404].includes(Number(error?.status || error?.code || error?.response?.status)) ? 'missing' : 'error')));
    }
    return levels.get(id);
  };
  const people = await Promise.all(rows.map(async row => ({ professionalId: Number(row.professional_id), name: row.full_name, calendar: row.email, access: await level(row.email) })));
  return { shareWith, salon: await level(salonCalendarId), people };
}
