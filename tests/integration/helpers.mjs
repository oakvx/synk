import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
export function testPool() {
  const connectionString=process.env.TEST_DATABASE_URL;
  if(!connectionString||process.env.SYNK_TEST_DB_ALLOW_RESET!=='1')throw new Error('TEST_DATABASE_URL and SYNK_TEST_DB_ALLOW_RESET=1 are required. Never use a salon DB.');
  const url=new URL(connectionString);
  if(decodeURIComponent(url.pathname)!=='/synk_test')throw new Error('Refusing to reset any database not named synk_test.');
  return new pg.Pool({connectionString,max:5});
}
export async function resetDatabase(pool) {
  const result=await pool.query('SELECT current_database() AS name');
  if(result.rows[0].name!=='synk_test')throw new Error('Database identity mismatch.');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await pool.query(fs.readFileSync(new URL('../../scripts/db/schema.sql',import.meta.url),'utf8'));
}
export async function seed(pool) {
  const pro=(await pool.query("INSERT INTO public.professionals(full_name,email) VALUES('Synthetic operator','operator@example.com') RETURNING professional_id")).rows[0].professional_id;
  await pool.query('INSERT INTO public.professional_emails(professional_id,email) VALUES($1,$2)',[pro,'operator@example.com']);
  const client=(await pool.query("INSERT INTO public.clients(full_name) VALUES('Synthetic client') RETURNING client_id")).rows[0].client_id;
  const service=(await pool.query("INSERT INTO public.services(service_name,default_duration_min,buffer_after_min) VALUES('Synthetic treatment',30,10) RETURNING service_id")).rows[0].service_id;
  await pool.query('INSERT INTO public.professional_services(professional_id,service_id) VALUES($1,$2)',[pro,service]);
  await pool.query('INSERT INTO public.professional_service_durations(professional_id,service_id,duration_min) VALUES($1,$2,45)',[pro,service]);
  await pool.query("INSERT INTO public.salon_business_hours(weekday,open_time,close_time) SELECT n,'09:00'::time,'18:00'::time FROM generate_series(1,7) n");
  return{pro:Number(pro),client:Number(client),service:Number(service)};
}

/** Una licenza finta ma firmata davvero, un bot finto e le porte PHP che servono alla prova. */
export async function startDashboard({ doors = ['dashboard'], bot, phonesFile = null, env = {} }) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'synk-http-'));
  fs.mkdirSync(path.join(folder, 'sessions')); fs.mkdirSync(path.join(folder, 'config'));
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const bytes = Buffer.from(JSON.stringify({ version: 1, customer: 'Synthetic integration fixture', plan: 'test', hwid: 'HW-INTEGRATION', expiry: Date.now() + 3600000, graceDays: 0 }));
  fs.writeFileSync(path.join(folder, 'license.txt'), `LIC=${bytes.toString('base64url')}\nSIG=${crypto.sign(null, bytes, privateKey).toString('base64url')}\n`);
  fs.writeFileSync(path.join(folder, 'public.pem'), publicKey.export({ type: 'spki', format: 'pem' }));
  const adminToken = crypto.randomBytes(32).toString('hex'), calls = [];
  const gate = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const call = { path: req.url, body: chunks.length ? JSON.parse(Buffer.concat(chunks)) : null };
    calls.push(call);
    res.setHeader('Content-Type', 'application/json');
    const [status, data] = req.headers['x-admin-token'] === adminToken ? await bot(call) : [401, {}];
    res.writeHead(status); res.end(JSON.stringify(data));
  });
  await new Promise(resolve => gate.listen(0, '127.0.0.1', resolve));
  const servers = [], bases = {};
  const port = async () => { const probe = net.createServer(); await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve)); const value = probe.address().port; await new Promise(resolve => probe.close(resolve)); return value; };
  const ports = {}; for (const door of doors) ports[door] = await port();
  if (phonesFile) fs.writeFileSync(path.join(folder, 'config/telefoni.json'), JSON.stringify(phonesFile(ports)));
  for (const door of doors) {
    const php = spawn(process.env.PHP_BINARY || 'php', ['-d', `session.save_path=${path.join(folder, 'sessions')}`, '-S', `127.0.0.1:${ports[door]}`, '-t', root, path.join(root, 'tests/integration/php-router.php')], { cwd: root,
      env: { ...process.env, TMPDIR: folder, DATABASE_URL: process.env.TEST_DATABASE_URL, APP_HWID: 'HW-INTEGRATION', LICENSE_FILE: path.join(folder, 'license.txt'), LICENSE_PUBLIC_KEY_FILE: path.join(folder, 'public.pem'), LICENSE_PUBLIC_KEY_PEM: '', HWID: '',
        DASHBOARD_PASSWORD: 'synthetic-test-password-only', ADMIN_TOKEN: adminToken, BOT_API_INTERNAL: `http://127.0.0.1:${gate.address().port}`, APP_DATA_DIR: path.join(folder, 'config'), TZ: 'Europe/Rome', TEST_DOOR: door, ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
    servers.push(php);
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Native PHP test server did not start.')), 15000);
      php.once('error', error => { clearTimeout(timeout); reject(error); });
      php.once('exit', code => { clearTimeout(timeout); reject(new Error(`Native PHP exited: ${code}`)); });
      php.stderr.on('data', chunk => { if (String(chunk).includes('Development Server')) { clearTimeout(timeout); resolve(); } });
    });
    bases[door] = `http://127.0.0.1:${ports[door]}`;
  }
  return { bases, ports, calls, folder, adminToken, async close() {
    for (const php of servers) if (php.exitCode === null) { php.kill(); await new Promise(resolve => php.once('exit', resolve)); }
    await new Promise(resolve => gate.close(resolve));
    fs.rmSync(folder, { recursive: true, force: true });
  } };
}
/** Entra in dashboard e restituisce una funzione che chiama le sue rotte. */
export async function loginDashboard(base) {
  const page = await fetch(`${base}/`); let cookie = page.headers.getSetCookie()[0].split(';')[0];
  const token = (await page.text()).match(/name="csrf" value="([a-f0-9]+)"/)[1];
  const entered = await fetch(`${base}/`, { method: 'POST', redirect: 'manual', headers: { Cookie: cookie }, body: new URLSearchParams({ password: 'synthetic-test-password-only', csrf: token }) });
  cookie = entered.headers.getSetCookie().at(-1).split(';')[0];
  const csrf = (await (await fetch(`${base}/`, { headers: { Cookie: cookie } })).text()).match(/name="csrf-token" content="([a-f0-9]+)"/)[1];
  return async (route, body, query = '') => {
    const response = await fetch(`${base}/?route=${route}${query}`, { method: body ? 'POST' : 'GET', headers: { Cookie: cookie, 'X-CSRF-Token': csrf, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: await response.json() };
  };
}
