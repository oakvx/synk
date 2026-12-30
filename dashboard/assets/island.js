'use strict';
/* isola in alto: menu quando e' ferma, si allarga per messaggi, avvisi e richieste da approvare */

const Island = { layer: 'nav', queue: [], busy: false, next: null };
const layerOf = name => document.querySelector(`#island [data-layer="${name}"]`);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const still = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** misura il contenuto e lascia che sia il css a molleggiare */
function islandFit() {
  const layer = layerOf(Island.layer), island = $('island');
  if (!layer?.offsetWidth) return;
  island.style.setProperty('width', `${layer.offsetWidth}px`);
  island.style.setProperty('height', `${layer.offsetHeight}px`);
}
function islandShow(name) {
  Island.layer = name;
  for (const layer of document.querySelectorAll('#island .layer')) layer.classList.toggle('is-on', layer.dataset.layer === name);
  islandFit();
}

/**
 * coda degli avvisi: uno alla volta, poi torna il menu. `run` prepara il contenuto e restituisce il livello.
 * se qualcuno sta usando il menu o ha un modulo aperto si aspetta: niente cambia sotto le dita
 */
function islandPush(event) {
  if (event.kind === 'talk') { // in una raffica contano gli ultimi messaggi
    const talks = Island.queue.filter(item => item.kind === 'talk');
    if (talks.length >= 4) Island.queue.splice(Island.queue.indexOf(talks[0]), 1);
  }
  Island.queue.push(event);
  if (!Island.busy) void islandRun();
}
async function islandRun() {
  Island.busy = true;
  while (Island.queue.length) {
    const event = Island.queue[0];
    if (!event.urgent) while ($('sheet').open || (Island.layer === 'nav' && $('island').matches(':hover, :focus-within'))) await wait(400);
    Island.queue.shift();
    islandShow(event.run());
    await Promise.race([Promise.all([wait(event.ms ?? 2500), event.also?.()]), new Promise(resolve => { Island.skip = resolve; })]);
    if (event.hold) await event.hold;
  }
  Island.busy = false;
  islandShow('nav');
}
const islandSkip = () => Island.skip?.();

/** avviso breve. con un modulo aperto gli errori si scrivono li' dentro: sotto non si vedrebbero */
function toast(message, bad = false, { fresh = false, also } = {}) {
  if (bad && $('sheet').open) {
    $('sheetError')?.remove();
    $('sheet').querySelector('.sheet-head').after(el('p', { id: 'sheetError', class: 'sheet-error', role: 'alert', text: message }));
    return;
  }
  islandPush({ kind: 'done', urgent: true, also, ms: bad ? Math.max(5000, message.length * 70) : Math.max(2200, message.length * 45), run() {
    $('toast').textContent = message;
    layerOf('done').className = `layer done${bad ? ' is-bad' : fresh ? ' is-new' : ''}`;
    return 'done';
  } });
}

/** in fondo al menu: il prossimo appuntamento, oppure cosa non va */
function islandNext({ alert = Island.alert, next = Island.next } = {}) {
  Object.assign(Island, { alert, next });
  const node = $('islandNext');
  node.hidden = !alert && !next;
  node.classList.toggle('is-bad', !!alert);
  node.textContent = alert ? alert.text : next ? `${time(next.start_time)} ${next.client_name.split(' ')[0]}` : '';
  node.title = alert ? '' : next ? `Prossimo: ${next.client_name}, ${next.service_names}` : '';
  islandFit();
}

/** lo spillone dei lavori finiti: stessa geometria del marchio (docs/brand/mark.mjs) */
const SPIKE_COLORS = ['var(--butter)', 'var(--red)', '#fff', 'var(--bottle)'], SPIKE_TILT = [[5, 14], [-7, -12], [6, 10], [-4, 8], [8, -9]];
function drawSpike(count, { dropping = false } = {}) {
  const make = (tag, props) => { const node = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [key, value] of Object.entries(props)) node.setAttribute(key, value); return node; };
  const shown = Math.min(count, 24), gap = Math.min(28, 230 / Math.max(shown, 1)), y = i => 274 - i * gap, ink = 'var(--ink)';
  const nodes = [make('ellipse', { cx: 100, cy: 312, rx: 44, ry: 13, fill: ink }), make('path', { fill: ink, d: `M97 ${shown ? y(0) : 41}H103V312H97Z${shown ? '' : 'M97 41L100 30L103 41Z'}` })];
  for (let i = 0; i < shown; i++) {
    const [tilt, skew] = SPIKE_TILT[i % 5];
    const points = [[-46 + skew, -15 - tilt], [46 + skew, -15 + tilt], [46 - skew, 15 + tilt], [-46 - skew, 15 - tilt]].map(([a, b]) => `${100 + a},${y(i) + b}`).join(' ');
    nodes.push(make('polygon', { points, fill: SPIKE_COLORS[i % 4], ...(dropping && i === shown - 1 ? { class: 'is-dropping' } : {}) }),
      make('path', { fill: ink, d: `M97 ${y(i)}V${i < shown - 1 ? `${y(i + 1)}H103` : '41L100 30L103 41'}V${y(i)}Z` }));
  }
  $('spike').replaceChildren(...nodes);
}

/** un foglietto in volo da un rettangolo a un altro. finisce esattamente dov'e' l'elemento vero */
async function flySlip(text, from, to, { color = 'var(--red)', landing = true } = {}) {
  if (still() || !document.body.animate || !from.width || !to.width) return;
  const base = landing ? to : from, other = landing ? from : to;
  const node = el('div', { class: 'fly', 'aria-hidden': 'true', text, style: { left: `${base.left}px`, top: `${base.top}px`, width: `${base.width}px`, height: `${base.height}px`, background: color } });
  document.body.append(node);
  const x = other.left + other.width / 2 - base.left - base.width / 2, y = other.top + other.height / 2 - base.top - base.height / 2;
  const frames = landing ?
    [{ transform: `translate(${x}px,${y}px) scale(.3,.5) rotate(-14deg)`, opacity: 0 }, { transform: `translate(${x * .75}px,${y * .6}px) scale(.9) rotate(11deg)`, opacity: 1, offset: .35 }, { transform: 'translate(0,-6px) rotate(-4deg)', offset: .78 }, { transform: 'none' }] :
    [{ transform: 'none' }, { transform: `translate(${x}px,${y}px) rotate(-10deg) scale(.35,.7)` }];
  await node.animate(frames, { duration: landing ? 1050 : 560, easing: 'cubic-bezier(.45,.1,.2,1)' }).finished.catch(() => {});
  node.remove();
}

document.addEventListener('DOMContentLoaded', () => {
  if (globalThis.ResizeObserver) { const watch = new ResizeObserver(() => islandFit()); for (const layer of document.querySelectorAll('#island .layer')) watch.observe(layer); }
  $('islandNext')?.addEventListener('click', () => void act(null, () => (Island.alert ? goTo(Island.alert.page) : Island.next && openAppointment(Island.next))));
  $('islandTalk')?.addEventListener('click', () => {
    const chat = Island.talk;
    Island.queue = Island.queue.filter(event => event.kind !== 'talk');
    islandSkip();
    if (chat) void goTo(`messaggi/${chat.replace(/@.*/, '')}`);
  });
});
