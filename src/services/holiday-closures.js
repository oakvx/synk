import { italianHolidays } from '../core/util/italian-holidays.js';

const KEY = 'holidays_seeded_until';

/**
 * Inserisce le feste nazionali fra le chiusure del salone, una sola volta per anno.
 * Restano normali righe di salon_closed_dates: se quel giorno il salone lavora basta
 * toglierle dalla dashboard, e non vengono piu' reinserite.
 */
export async function seedHolidayClosures(db, now = new Date()) {
  const until = now.getFullYear() + 1;
  const stored = await db.query('SELECT setting_value FROM public.salon_settings WHERE setting_key=$1', [KEY]);
  const done = Number(stored.rows[0]?.setting_value) || 0;
  if (done >= until) return { added: 0 };
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const days = italianHolidays(Math.max(done + 1, now.getFullYear()), until).filter(day => day >= today);
  const inserted = await db.query(
    'INSERT INTO public.salon_closed_dates(day) SELECT unnest($1::date[]) ON CONFLICT DO NOTHING', [days]);
  await db.query(`INSERT INTO public.salon_settings(setting_key,setting_value) VALUES($1,$2)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=now()`, [KEY, String(until)]);
  return { added: inserted.rowCount };
}
