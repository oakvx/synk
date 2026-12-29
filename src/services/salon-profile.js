/**
 * Dati pubblici del salone usati nei messaggi. Fonte: impostazioni della dashboard,
 * con le variabili d'ambiente come valore iniziale. Nessun dato di ripiego inventato:
 * se manca un'informazione il bot lo dice e rimanda al salone.
 */
const KEYS = Object.freeze({
  salon_name: 'SALON_NAME', salon_phone: 'SALON_PHONE', salon_address: 'SALON_ADDRESS',
  review_url: 'REVIEW_URL', appointment_notice: 'APPOINTMENT_NOTICE', booking_approval: 'BOOKING_APPROVAL',
});

export function applySalonSettings(settings = {}, env = process.env) {
  for (const [key, name] of Object.entries(KEYS)) {
    if (typeof settings[key] === 'string') env[name] = settings[key];
  }
}

export function salonProfile(env = process.env) {
  const read = name => String(env[name] || '').trim();
  return {
    name: read('SALON_NAME').slice(0, 80) || 'questa attività',
    phone: read('SALON_PHONE').slice(0, 35),
    address: read('SALON_ADDRESS').slice(0, 200),
    notice: read('APPOINTMENT_NOTICE').slice(0, 500),
    reviewUrl: read('REVIEW_URL').slice(0, 300),
  };
}

/** "chiamaci allo 0536..." oppure "contattaci direttamente" quando il numero non e' impostato. */
export function callUs(env = process.env) {
  const { phone } = salonProfile(env);
  return phone ? `chiamaci al ${phone}` : 'contattaci direttamente';
}
