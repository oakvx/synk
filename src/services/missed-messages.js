/**
 * PC spento o WhatsApp scollegato: alla riconnessione i messaggi arrivati nel frattempo ci sono,
 * ma non vengono annunciati come nuovi. Si riprendono quelli ancora da leggere, scritti dopo
 * l'ultimo momento in cui synk era collegato. Al primo collegamento non si risponde a vecchie chat.
 */
const KEY = 'whatsapp_last_online';
const LONGEST = 48 * 60 * 60 * 1000;

export async function markOnline(db, now = Date.now()) {
  await db.query(`INSERT INTO public.salon_settings(setting_key,setting_value) VALUES($1,$2)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=now()`, [KEY, new Date(now).toISOString()]);
}

export async function recoverMissedMessages({ db, client, now = Date.now() }) {
  const result = await db.query('SELECT setting_value FROM public.salon_settings WHERE setting_key=$1', [KEY]);
  const last = Date.parse(result.rows[0]?.setting_value);
  if (!Number.isFinite(last)) return 0;
  return client.replayUnread({ since: Math.max(last - 60_000, now - LONGEST) });
}
