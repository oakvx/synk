/**
 * Tiene viva la connessione WhatsApp senza trascinare giu' il resto. Prima una sessione
 * scaduta chiudeva il processo: spariva la dashboard e gli appuntamenti non arrivavano
 * piu' su Google Calendar. Ora si ricrea solo il client, con attese crescenti.
 */
export function createWhatsAppSupervisor({ createClient, onMessage, onReady = () => {}, onDown = () => {},
  status = {}, logger = () => {}, delays = [5, 15, 60, 300], wait = (ms, signal) => sleep(ms, signal) }) {
  let current = null, stopped = false, running = null, failures = 0;
  const abort = new AbortController();

  async function session() {
    let down;
    const fatal = new Promise(resolve => { down = resolve; });
    const client = createClient({ onFatal: error => down(error) });
    current = client;
    client.onMessage(message => onMessage(message));
    try {
      await client.initialize();
      if (stopped) return;
      failures = 0;
      status.whatsappSince = new Date().toISOString();
      onReady(client);
      const error = await Promise.race([fatal, aborted(abort.signal)]);
      if (error) throw error;
    } finally {
      status.online = false;
      onDown();
      if (!stopped) await client.destroy().catch(() => {});
    }
  }

  async function loop() {
    while (!stopped) {
      try { await session(); }
      catch (error) {
        if (stopped) return;
        status.whatsappError = error?.code || 'WHATSAPP_FAILED';
        logger('warn', 'whatsapp_session_ended', { code: status.whatsappError, attempt: failures + 1 });
      }
      if (stopped) return;
      const seconds = delays[Math.min(failures++, delays.length - 1)];
      status.whatsappRetryAt = new Date(Date.now() + seconds * 1000).toISOString();
      await wait(seconds * 1000, abort.signal);
      status.whatsappRetryAt = null;
    }
  }

  return {
    start() { running ??= loop(); return running; },
    client: () => current,
    beginShutdown() { stopped = true; current?.beginShutdown(); },
    async stop() {
      stopped = true;
      abort.abort();
      await current?.destroy().catch(() => {});
      await running?.catch(() => {});
    },
  };
}

function aborted(signal) {
  return new Promise(resolve => {
    if (signal.aborted) resolve(null);
    else signal.addEventListener('abort', () => resolve(null), { once: true });
  });
}
function sleep(ms, signal) {
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}
