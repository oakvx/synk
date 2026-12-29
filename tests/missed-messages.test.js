import test from 'node:test';
import assert from 'node:assert/strict';
import { markOnline, recoverMissedMessages } from '../src/services/missed-messages.js';
import { pinRelativeDays } from '../src/core/util/date-parser.js';

const HOUR = 3_600_000;
function salon() {
  let value;
  return { query: async (sql, args) => { if (sql.startsWith('SELECT')) return { rows: value ? [{ setting_value: value }] : [] }; value = args[1]; return { rowCount: 1 }; } };
}
const client = () => { const calls = []; return { calls, replayUnread: async ({ since }) => { calls.push(since); return 2; } }; };

test('al primo collegamento non si risponde a vecchie chat', async () => {
  const c = client();
  assert.equal(await recoverMissedMessages({ db: salon(), client: c }), 0);
  assert.equal(c.calls.length, 0);
});
test('dopo una notte si riparte dall\'ultimo minuto collegato, al massimo due giorni', async () => {
  const db = salon(), c = client(), now = Date.parse('2026-12-29T08:30:00Z');
  await markOnline(db, now - 13 * HOUR);
  assert.equal(await recoverMissedMessages({ db, client: c, now }), 2);
  await markOnline(db, now - 300 * HOUR);
  await recoverMissedMessages({ db, client: c, now });
  assert.deepEqual(c.calls, [now - 13 * HOUR - 60_000, now - 48 * HOUR]);
});
test('"domani" scritto ieri sera e\' oggi', () => {
  const now = new Date(2026, 11, 29, 8, 30), lastNight = new Date(2026, 11, 28, 23, 10);
  assert.equal(pinRelativeDays('piega domani alle 10', lastNight, now), 'piega 29/12/2026 alle 10');
  assert.equal(pinRelativeDays('Dopodomani o sabato? oggi no', lastNight, now), '30/12/2026 o sabato? 28/12/2026 no');
  assert.equal(pinRelativeDays('piega domani alle 10', new Date(2026, 11, 29, 8, 0), now), 'piega domani alle 10');
  assert.equal(pinRelativeDays('piega domani', undefined, now), 'piega domani');
});
