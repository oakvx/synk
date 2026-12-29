/** Il processo vero (src/index.js) con WhatsApp che non parte: l'agenda deve funzionare lo stesso. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { enqueueCalendarJob } from '../../src/services/calendar-outbox.js';
import { resetDatabase, seed, testPool } from './helpers.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const freePort = () => new Promise(resolve => {
  const server = net.createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
});
async function until(check, what, timeout = 40_000) {
  for (const end = Date.now() + timeout; Date.now() < end;) {
    const value = await check().catch(() => null);
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Tempo scaduto: ${what}`);
}

test('senza WhatsApp: dashboard API, Google Calendar e spegnimento funzionano', { timeout: 120_000 }, async t => {
  const db = testPool();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'synk-process-'));
  await resetDatabase(db);
  const ids = await seed(db);
  // Chat rimasta a meta' per uno spegnimento improvviso: non deve impedire il riavvio
  await db.query("INSERT INTO public.chat_sessions(chat_id,lang) VALUES('393330000001@c.us','it')");
  await db.query("INSERT INTO public.chat_messages(chat_id,direction,body) VALUES('393330000001@c.us','in','ciao')");
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const licence = Buffer.from(JSON.stringify({ version: 1, customer: 'Prova', plan: 'test', hwid: 'HW-PROVA', expiry: Date.now() + 3_600_000, graceDays: 0 }));
  fs.writeFileSync(path.join(folder, 'license.txt'),
    `LIC=${licence.toString('base64url')}\nSIG=${crypto.sign(null, licence, privateKey).toString('base64url')}\n`);
  fs.writeFileSync(path.join(folder, 'public.pem'), publicKey.export({ type: 'spki', format: 'pem' }));

  const port = await freePort();
  const token = crypto.randomBytes(32).toString('hex');
  const child = spawn(process.execPath, ['--import', './tests/integration/fake-google.mjs', 'src/index.js'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL, NODE_ENV: 'production', TZ: 'Europe/Rome', APP_DATA_DIR: path.join(folder, 'data'),
      SESSION_PATH: path.join(folder, 'session'), LICENSE_FILE: path.join(folder, 'license.txt'), LICENSE_PUBLIC_KEY_FILE: path.join(folder, 'public.pem'),
      LICENSE_PUBLIC_KEY_PEM: '', APP_HWID: 'HW-PROVA', HWID: '', CALENDAR_ID: 'salone@example.com', ADMIN_TOKEN: token, ADMIN_HOST: '127.0.0.1',
      ADMIN_PORT: String(port), PORT: String(port), GOOGLE_CREDENTIALS_JSON: '{"client_email":"test@example.com","private_key":"x"}',
      CALENDAR_OUTBOX_ENABLED: '1', CALENDAR_INBOUND_SYNC: '1', AI_ENABLED: '0', PUPPETEER_EXECUTABLE_PATH: path.join(folder, 'nessun-browser') } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
  const exited = new Promise(resolve => child.once('exit', resolve));
  t.after(async () => { if (child.exitCode === null) child.kill('SIGKILL'); await exited; await db.end(); fs.rmSync(folder, { recursive: true, force: true }); });

  const api = async route => (await fetch(`http://127.0.0.1:${port}${route}`, { headers: { 'X-Admin-Token': token } })).json();
  try {
    await until(() => fetch(`http://127.0.0.1:${port}/health`).then(r => r.ok), 'API del processo');
    await until(async () => output.includes('whatsapp_session_ended'), 'errore WhatsApp');
    assert.equal(child.exitCode, null, 'il processo resta vivo');
    assert.equal((await api('/status')).online, false);

    // Un appuntamento creato dalla dashboard arriva su Google anche ora
    const start = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const { rows: [appointment] } = await db.query(`INSERT INTO public.appointments(client_id,professional_id,service_id,start_time,end_time,status)
      VALUES($1,$2,$3,$4,$4::timestamptz + interval '30 minutes','confirmed') RETURNING appointment_id`, [ids.client, ids.pro, ids.service, start]);
    await enqueueCalendarJob(db, { operation: 'create', eventId: crypto.randomBytes(12).toString('hex'),
      payload: { appointmentId: Number(appointment.appointment_id) }, calendarId: 'operator@example.com' });
    await until(async () => (await db.query(`SELECT 1 FROM public.appointment_calendar WHERE appointment_id=$1`, [appointment.appointment_id])).rowCount, 'evento su Google Calendar');

    child.kill('SIGTERM');
    assert.equal(await exited, 0, 'spegnimento pulito');
  } catch (error) { error.message += `\n--- log ---\n${output.slice(-3000)}`; throw error; }
});
