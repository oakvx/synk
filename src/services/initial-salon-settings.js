import {validateSetting} from './salon-settings.js';

// Runs on the importer's transaction. Never replace preferences already edited
// in the dashboard, including on a manual repeat of the initial import.
export async function seedInitialSalonSettings(db, config) {
  const values = [];
  if (config.salonName !== undefined) values.push(['salon_name', validateSetting('salon_name', config.salonName)]);
  // Chi ha gia' risposto nella guida di installazione non si sente rifare la domanda dalla dashboard.
  if (['solo', 'squadra'].includes(config.teamMode)) values.push(['team_mode', config.teamMode]);
  for (const pair of values) await db.query(`INSERT INTO public.salon_settings(setting_key,setting_value)
    VALUES($1,$2) ON CONFLICT(setting_key) DO NOTHING`, pair);
}
