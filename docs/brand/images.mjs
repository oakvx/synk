/**
 * Immagini del README e tavola del marchio: pagine HTML fotografate con Chromium.
 * Le schermate usano la dashboard vera con i dati inventati di fixtures.mjs, senza server ne' provider.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { COLORS, icon, wordmark } from './mark.mjs';
import { GIANFRANCA, NOW, RESPONSES } from './fixtures.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const embed = name => `data:font/woff2;base64,${fs.readFileSync(path.join(root, name)).toString('base64')}`;
const page = (width, height, css, body) => `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:Onest;src:url(${embed('assets/onest.woff2')});font-weight:100 900}@font-face{font-family:Penna;src:url(${embed('docs/brand/penna.woff2')})}
*{box-sizing:border-box;margin:0}body{width:${width}px;height:${height}px;overflow:hidden;font-family:Onest;-webkit-font-smoothing:antialiased}svg{display:block}
.note{position:absolute;padding:.52em .62em .45em;background:#fff;color:#1b3fae;font-family:Penna;line-height:1;white-space:nowrap;clip-path:polygon(0 0,100% 2%,98.5% 100%,1% 97%)}${css}</style>${body}`;
const notes = (list, size) => list.map(([text, x, y, turn]) => `<span class="note" style="left:${x}%;top:${y}%;rotate:${turn}deg;font-size:${size}px">${text}</span>`).join('');

/** a sinistra come si fa oggi, a destra synk */
const COVER = (width, height) => page(width, height, `
  body{display:grid;grid-template-columns:42% 1fr}.mess{position:relative;overflow:hidden;background:${COLORS.bottiglia}}.synk{background:${COLORS.verdeacqua};display:grid;align-content:center;justify-items:start;padding:0 8% 0 9%;row-gap:${height * .055}px}.synk svg{width:100%;height:auto;max-height:${height * .5}px}
  p{font-size:${height * .054}px;line-height:1.28;font-weight:650;letter-spacing:-.012em}`,
`<div class="mess">${notes([['Gianfranca giov??', 5, 8, -8], ['richiamare Piero!!', 52, 14, 6], ['4 o 4 e mezza?', 9, 32, 4], ['chi era Enzo?', 57, 38, -9], ['freni sig. Moretti', 5, 55, -3], ['spostare Ida', 55, 61, 7], ['NON DIMENTICARE', 7, 79, -5], ['Tea dopo le 4', 56, 84, 3]], Math.min(height * .054, width * .0245))}</div>
<div class="synk">${wordmark()}<p>Ti scrivono su WhatsApp.<br>synk se l’è già segnato.</p></div>`);

/** schema dell'architettura: i dati stanno nel riquadro scuro, cioe' sul computer dell'attivita' */
const SCHEMA = () => {
  const card = (x, y, w, title, text, fill = COLORS.bianco) => `<path fill="${fill}" d="M${x} ${y}h${w}l-4 130h-${w - 9}Z"/><text x="${x + 28}" y="${y + 56}" font-size="35" font-weight="700" letter-spacing="-.5">${title}</text><text x="${x + 28}" y="${y + 98}" font-size="26" font-weight="500">${text}</text>`;
  const line = (d, color, { both = false, dashed = false } = {}) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="5" stroke-linejoin="round"${dashed ? ' stroke-dasharray="4 13" stroke-linecap="round"' : ''} marker-end="url(#a${color.slice(1)})"${both ? ` marker-start="url(#a${color.slice(1)})"` : ''}/>`;
  const arrow = color => `<marker id="a${color.slice(1)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="${color}"/></marker>`;
  const label = (x, y, text) => `<text x="${x}" y="${y}" font-size="24" font-weight="600" fill="#fff">${text}</text>`;
  const black = '#000', white = '#ffffff';
  return page(1600, 880, `body{background:${COLORS.verdeacqua}}text{font-family:Onest}`, `<svg width="1600" height="880" viewBox="0 0 1600 880"><defs>${arrow(black)}${arrow(white)}</defs>
<rect x="480" y="40" width="1070" height="800" rx="44" fill="${COLORS.bottiglia}"/><text x="530" y="108" font-size="35" font-weight="700" fill="#fff" letter-spacing="-.5">Il computer dell’attività</text>
${card(50, 150, 330, 'Cliente', 'scrive un messaggio')}${card(50, 390, 330, 'WhatsApp', 'WhatsApp Web')}${card(50, 630, 330, 'Google Calendar', 'gli appuntamenti')}
${card(540, 150, 400, 'Dashboard', 'PHP, si apre nel browser')}${card(540, 390, 400, 'Bot', 'Node.js, risponde e segna', COLORS.giallo)}${card(540, 630, 400, 'Ollama', 'AI locale, facoltativa')}
${card(1120, 390, 370, 'PostgreSQL', 'agenda e clienti')}${card(1120, 630, 370, 'Copie', 'una al giorno')}
${line('M215 288V380', black, { both: true })}${line('M388 440H532', black, { both: true })}
<path d="M388 695H430V490H480" fill="none" stroke="#000" stroke-width="5" stroke-linejoin="round" marker-start="url(#a000)"/>${line('M480 490H532', white)}
<path d="M388 440H480" stroke="#000" stroke-width="5"/>${line('M480 440H532', white)}
${line('M740 288V380', white)}${label(762, 343, 'token interno')}${line('M740 528V620', white, { dashed: true })}${line('M948 455H1110', white)}${line('M948 215H1305V380', white)}${line('M1305 528V620', white)}</svg>`);
};

const swatches = [['Verde acqua', 'verdeacqua', '#000'], ['Bottiglia', 'bottiglia', '#fff'], ['Rosso', 'rosso', '#000'], ['Giallo', 'giallo', '#000'], ['Nero', 'nero', '#fff']];
const BOARD = page(1600, 1180, `
  body{display:grid;grid-template:560px 330px 290px/repeat(5,1fr);background:#fff}.big{grid-column:1/4;background:${COLORS.verdeacqua};display:grid;place-items:center}.big svg{width:760px;height:auto}
  .side{grid-column:4/6;display:grid;grid-template-rows:1fr 1fr}.side>*{display:grid;place-items:center}.side svg{width:340px;height:auto}.dark{background:#000}.shade{padding:22px 24px;font-size:20px;line-height:1.4}.shade b{display:block;font-size:26px;font-weight:700}
  .foot{grid-column:1/6;display:flex;align-items:center;justify-content:space-between;padding:0 70px}.icons{display:flex;align-items:end;gap:26px}.type{font-size:76px;font-weight:700;letter-spacing:-.018em;line-height:1.1}.type small{display:block;font-size:24px;font-weight:450;letter-spacing:0;margin-top:14px}`,
`<div class="big">${wordmark()}</div><div class="side"><div>${wordmark({ sheets: [COLORS.giallo, COLORS.rosso, COLORS.verdeacqua] })}</div><div class="dark">${wordmark({ ink: '#fff' })}</div></div>
${swatches.map(([name, key, ink]) => `<div class="shade" style="background:${COLORS[key]};color:${ink}"><b>${name}</b>${COLORS[key]}</div>`).join('')}
<div class="foot"><div class="type">Giovedì 11 marzo<small>Onest, 700 per i titoli e 450 per il testo</small></div><div class="icons">${[[150], [76], [40, true], [22, true]].map(([size, small]) => icon({ small }).replace('<svg ', `<svg width="${size}" height="${size}" `)).join('')}</div></div>`);

function serve() {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const route = url.searchParams.get('route') || url.searchParams.get('path')?.split('?')[0];
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    if (route) { response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(RESPONSES[route] || {})); return; }
    if (url.pathname === '/') { response.writeHead(200, { 'Content-Type': 'text/html' }).end(fs.readFileSync(path.join(root, 'dashboard/view.html'), 'utf8').replaceAll('{{CSRF_TOKEN}}', 'x').replaceAll('{{VERSION}}', 'demo')); return; }
    if (!/^\/(?:assets|dashboard\/assets)\/[\w.-]+$/.test(url.pathname)) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(url.pathname)] || 'application/octet-stream' }).end(fs.readFileSync(path.join(root, url.pathname)));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/` })));
}

export async function build(write) {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--lang=it-IT', ...(process.env.CHROME_NO_SANDBOX === '1' ? ['--no-sandbox'] : [])] });
  const { server, base } = await serve();
  const shot = async (name, { width, height, scale = 1 }, prepare) => {
    const tab = await browser.newPage();
    const errors = [];
    tab.on('pageerror', error => errors.push(error.message));
    await tab.setViewport({ width, height, deviceScaleFactor: scale });
    await prepare(tab);
    await tab.evaluate(() => document.fonts.ready);
    if (errors.length) throw new Error(`${name}: ${errors[0]}`);
    write(name, Buffer.from(await tab.screenshot(name.endsWith('.webp') ? { type: 'webp', quality: 88 } : { type: 'png' })));
    await tab.close();
  };
  /** `code` gira nella pagina gia' pronta: serve a fermare l'isola nel momento giusto */
  const dashboard = (hash, { theme = 'chiaro', code, pause = 900 } = {}) => async tab => {
    await tab.evaluateOnNewDocument((now, theme) => {
      const Real = Date, at = Real.parse(now);
      globalThis.Date = class extends Real { constructor(...args) { super(...(args.length ? args : [at])); } static now() { return at; } };
      localStorage.setItem('synk.theme', theme);
    }, NOW, theme);
    await tab.goto(`${base}#${hash}`, { waitUntil: 'networkidle0' });
    await tab.evaluate(async code => { await document.fonts.ready; if (code) await (0, eval)(`(async()=>{${code}})()`); }, code);
    await new Promise(resolve => setTimeout(resolve, pause));
  };
  const talk = `Agenda.fresh.add(${GIANFRANCA}); renderAgenda(); talkEvent({ chatId: '1@c.us', clientName: 'Gianfranca Bo', direction: 'in', body: RESPONSE });`.replace('RESPONSE', JSON.stringify(RESPONSES['/api/messages'].messages[0].body));
  try {
    fs.mkdirSync(path.join(root, 'docs/assets'), { recursive: true });
    await shot('docs/assets/copertina.png', { width: 1600, height: 720, scale: 1.5 }, tab => tab.setContent(COVER(1600, 720)));
    await shot('docs/assets/anteprima-social.png', { width: 1280, height: 640 }, tab => tab.setContent(COVER(1280, 640)));
    await shot('docs/assets/marchio.png', { width: 1600, height: 1180 }, tab => tab.setContent(BOARD));
    await shot('docs/assets/schema.png', { width: 1600, height: 880, scale: 1.5 }, tab => tab.setContent(SCHEMA()));
    const desk = { width: 1440, height: 900, scale: 1.5 };
    await shot('docs/assets/agenda.webp', desk, dashboard('agenda', { code: talk }));
    await shot('docs/assets/agenda-scura.webp', desk, dashboard('agenda', { theme: 'scuro' }));
    await shot('docs/assets/messaggi.webp', desk, dashboard('messaggi', { code: "document.querySelector('#chatList .row:nth-child(2)').click()" }));
    await shot('docs/assets/numeri.webp', desk, dashboard('numeri'));
    await shot('docs/assets/telefono.webp', { width: 390, height: 780, scale: 2 }, dashboard('agenda'));
  } finally { await browser.close(); server.close(); }
}
