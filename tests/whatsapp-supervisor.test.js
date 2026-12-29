import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhatsAppSupervisor } from '../src/services/whatsapp-supervisor.js';

/** Client finto: `plan` dice per ogni sessione se l'avvio riesce. */
function lab(plan, options = {}) {
  const clients = [], waits = [], events = [], status = { online: false };
  const supervisor = createWhatsAppSupervisor({ status,
    createClient: ({ onFatal }) => {
      const ok = plan[clients.length] ?? true;
      const client = { onFatal, destroyed: 0, handlers: [], onMessage(fn) { this.handlers.push(fn); },
        async initialize() { if (!ok) throw Object.assign(new Error('no'), { code: 'INIT' }); status.online = true; },
        async destroy() { this.destroyed++; }, beginShutdown() { events.push('begin'); } };
      clients.push(client); return client;
    },
    onMessage: message => events.push(message), onReady: () => events.push('ready'), onDown: () => events.push('down'),
    wait: async ms => { waits.push(ms / 1000); await new Promise(setImmediate); }, ...options });
  return { supervisor, clients, waits, events, status };
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };

test('sessione caduta: si ricrea solo il client e si torna a ricevere', async () => {
  const { supervisor, clients, events, status } = lab([]);
  void supervisor.start(); await settle();
  assert.equal(status.online, true);
  clients[0].onFatal(Object.assign(new Error('x'), { code: 'LOGOUT' })); await settle();
  assert.equal(clients.length, 2);
  assert.equal(clients[0].destroyed, 1);
  assert.equal(supervisor.client(), clients[1]);
  assert.equal(status.online, true);
  clients[1].handlers[0]('ciao');
  assert.deepEqual(events, ['ready', 'down', 'ready', 'ciao']);
  await supervisor.stop();
});
test('attese crescenti finche\' non si ricollega, poi si azzerano', async () => {
  const { supervisor, clients, waits, status } = lab([false, false, false, false, false, true, true]);
  void supervisor.start(); await settle();
  assert.deepEqual(waits, [5, 15, 60, 300, 300]);
  assert.equal(status.whatsappError, 'INIT');
  clients[5].onFatal(new Error('giu\'')); await settle();
  assert.equal(waits.at(-1), 5);
  await supervisor.stop();
});
test('spegnimento durante l\'attesa: nessun nuovo client', async () => {
  const { supervisor, clients } = lab([false], { wait: (ms, signal) => new Promise(resolve => signal.addEventListener('abort', resolve)) });
  void supervisor.start(); await settle();
  supervisor.beginShutdown(); await supervisor.stop(); await settle();
  assert.equal(clients.length, 1);
});
