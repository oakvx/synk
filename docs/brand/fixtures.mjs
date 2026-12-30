/** Un'officina inventata per le schermate: nessun nome, numero o appuntamento e' reale. */
const pros = [['Luca Berti', 'luca'], ['Marta Serra', 'marta'], ['Ivan Riva', 'ivan']];
const services = [['Tagliando', 60, 120], ['Cambio gomme', 45, 60], ['Freni', 60, 90], ['Revisione', 60, 79], ['Batteria', 30, 25], ['Diagnosi', 45, 40]];
// persona, ora, servizi, cliente, stato
const day = [
  [1, '08:30', [1], 'Piero Galli'], [1, '09:45', [2], 'Nadia Testa'], [1, '10:30', [4], 'Enzo Ferri'], [1, '11:45', [5], 'Carla Dini'], [1, '14:00', [1, 5], 'Sig. Moretti'], [1, '16:30', [6], 'Tea Rossi', 'pending'],
  [2, '09:00', [6], 'Bruno Sala'], [2, '10:15', [1], 'Olga Marini'], [2, '12:00', [5], 'Fabio Neri'], [2, '14:00', [3], 'Zoe Mancini'], [2, '15:15', [4, 5], 'Ditta Rossi'], [2, '17:00', [2], 'Mara Villa'],
  [3, '08:45', [3], 'Dario Po'], [3, '11:00', [4], 'Ida Longo', 'pending'], [3, '14:00', [2], 'Vera Costa'], [3, '16:00', [3], 'Gianfranca Bo'], [3, '17:15', [2], 'Rino Blu'],
];
const week = { '2027-03-08': 10, '2027-03-09': 13, '2027-03-10': 9, '2027-03-11': 17, '2027-03-12': 14, '2027-03-13': 5 };
export const NOW = '2027-03-11T09:40:00Z'; // giovedi, 10:40 a Roma
export const GIANFRANCA = 1115;

const appointments = Object.entries(week).flatMap(([date, count]) => day.slice(0, count).map(([pro, start, ids, client, status = 'confirmed'], index) => {
  const minutes = ids.reduce((sum, id) => sum + services[id - 1][1], 0), from = new Date(`${date}T${start}:00+01:00`);
  return { appointment_id: Number(date.slice(8)) * 100 + index, client_id: index + 1, client_name: client, client_phone: `39333000${String(1000 + index)}`, professional_id: pro, professional_name: pros[pro - 1][0],
    service_ids: ids, service_names: ids.map(id => services[id - 1][0]).join(' + '), start_time: from.toISOString(), end_time: new Date(+from + minutes * 60_000).toISOString(),
    status: date === '2027-03-11' ? status : 'confirmed', price: ids.reduce((sum, id) => sum + services[id - 1][2], 0), updated_at: '1', calendar_status: 'synced' };
}));
const at = time => `2027-03-11T${time}:00+01:00`;
const chat = (number, clientName, preview, time, extra = {}) => ({ chatId: `39333000${number}@c.us`, clientName, preview, lastActiveAt: at(time), paused: false, wantsHuman: false, ...extra });

const past = [['2026-04', 96, 9, 3], ['2026-05', 118, 12, 4], ['2026-06', 131, 10, 2], ['2026-07', 142, 15, 5], ['2026-08', 61, 6, 1], ['2026-09', 137, 11, 4], ['2026-10', 149, 13, 3], ['2026-11', 154, 12, 2], ['2026-12', 128, 17, 4], ['2027-01', 139, 11, 3], ['2027-02', 158, 12, 2], ['2027-03', 63, 5, 1]];
const full = [[62, 71, 55, 48, 88, 96], [74, 80, 61, 57, 93, 100], [81, 77, 66, 60, 97, 91], [58, 49, 52, 41, 86, 73], [44, 22, 38, 35, 79, null], [51, 18, 42, 39, 84, null], [63, 15, 47, 52, 90, null], [72, 26, 58, 61, 95, null], [66, 31, 49, 55, 82, null]];
const numbers = {
  month: '2027-03', current: true, first: '2026-04', now: { kept: 63, cancelled: 5, missed: 1, clients: 57, fresh: 14, value: 4815, unpriced: 0, ahead: 71 }, before: { month: '2027-02', kept: 57, cancelled: 6, missed: 1, clients: 51, fresh: 9 },
  months: past.map(([month, kept, cancelled, missed]) => ({ month, kept, cancelled, missed })), services: [['Cambio gomme', 21], ['Tagliando', 16], ['Freni', 11], ['Revisione', 9], ['Diagnosi', 7], ['Batteria', 4]].map(([name, count]) => ({ name, count })),
  fill: { from: '2027-01-14', to: '2027-03-10', hours: [8, 9, 10, 11, 14, 15, 16, 17, 18], days: [1, 2, 3, 4, 5, 6].map((weekday, i) => ({ weekday, cells: full.map(row => row[i]) })),
    fullest: { weekday: 6, half: 'mattina', percent: 92 }, emptiest: { weekday: 2, half: 'pomeriggio', percent: 21 } },
};

export const RESPONSES = {
  '/api/analytics': numbers,
  db_catalog: { services: services.map(([service_name, default_duration_min, base_price], i) => ({ service_id: i + 1, service_name, default_duration_min, buffer_after_min: 0, base_price, is_active: true, synonyms: '' })),
    professionals: pros.map(([full_name, mail], i) => ({ professional_id: i + 1, full_name, email: `${mail}@example.com`, is_active: true, days_off: '' })),
    assignments: pros.flatMap((_, pro) => services.map((service, id) => ({ professional_id: pro + 1, service_id: id + 1, duration_min: service[1] }))) },
  db_appointments: { appointments, maintenance: false },
  '/api/schedule': { closedDates: [], hours: [1, 2, 3, 4, 5, 6, 7].map(weekday => ({ weekday, closed: weekday === 7, open: '08:30', close: weekday === 6 ? '13:00' : '18:30', breakStart: weekday === 6 ? '' : '12:30', breakEnd: weekday === 6 ? '' : '14:00' })) },
  '/api/absences': { absences: [], professionals: [] },
  '/api/live': { cursor: '1.1.1', changed: false, messages: [], bookings: [] },
  '/api/operations': { whatsapp: true, database: true, syncStatus: 'ok', lastSync: '2027-03-11T09:39:00Z', humanRequests: 1, backlog: [], incidents: {} },
  '/api/chats': { chats: [chat(2001, 'Lia Fabbri', 'è per il furgone della ditta, avete posto lunedì?', '10:31', { paused: true, wantsHuman: true }), chat(1015, 'Gianfranca Bo', 'Prenotazione confermata. Giovedì 11 marzo alle 16:00', '10:22'),
    chat(1004, 'Sig. Moretti', 'Spostato: giovedì 11 marzo alle 14:00', '09:58'), chat(2004, 'Alba Greco', '*Cambio gomme* • 60€ • 45 min', '09:41'), chat(1003, 'Carla Dini', 'Ti aspettiamo oggi alle 11:45', '08:30')] },
  '/api/messages': { messages: [['in', 'ciao senti, oggi verso le 4 riesci a guardarmi i freni?', '10:20'], ['out', 'Giovedì 11 marzo, orari liberi:\n\nPomeriggio: 16:00 • 16:30\n\nScrivimi l’orario che preferisci, oppure un altro giorno.', '10:20'], ['in', 'le 4 va benissimo', '10:21'],
    ['out', 'Riepilogo:\n*Freni* • 90€\n*giovedì 11 marzo alle 16:00* con Ivan Riva\nA nome di Gianfranca Bo\n\nConfermi? Rispondi *sì*, oppure scrivi cosa cambiare.', '10:21'], ['in', 'sì perfetto grazie!!', '10:22'],
    ['out', 'Prenotazione confermata.\n*Giovedì 11 marzo alle 16:00 - Freni con Ivan Riva*\n\nPer spostarla o disdirla scrivimi quando vuoi.', '10:22']].map(([direction, body, time]) => ({ direction, body, at: at(time) })) },
};
