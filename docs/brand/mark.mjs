/**
 * Il marchio di synk: lo spillone da banco dove finivano tutti i foglietti, e che ora si riempie da solo.
 * Lo stesso disegno e' logo, icona e, nella dashboard, la pila dei lavori finiti (dashboard/assets/island.js).
 */
export const COLORS = { verdeacqua: '#a9dcc6', bottiglia: '#0b5c4b', rosso: '#ee4b2b', giallo: '#ffc83d', nero: '#000', bianco: '#fff' };

/** inclinazione e scorcio di ogni foglietto, dal basso */
const TILT = [[5, 14], [-7, -12], [6, 10]];
/** contorni di "synk" in Onest 800: il marchio non dipende da un carattere installato. linea di base a y=0 */
const WORD = 'M26.2 0.8Q22.4 0.8 18.4-0.1Q14.5-1 11.1-3Q7.7-5 5.4-8.5Q3.1-12 2.3-17.3L18.3-17.3Q18.9-15.7 20.2-14.6Q21.4-13.4 23.3-12.9Q25.1-12.3 27-12.3Q28.3-12.3 29.5-12.5Q30.7-12.7 31.7-13.2Q32.6-13.7 33.1-14.5Q33.6-15.2 33.6-16.3Q33.6-17.7 32.8-18.4Q31.9-19.2 30.4-19.7Q28.9-20.1 27-20.5Q25.1-21 23.1-21.4Q21-21.7 19.1-22.2Q15.2-23.1 11.7-24.7Q8.2-26.4 6-29.5Q3.8-32.5 3.8-37.6Q3.8-42 5.7-45.1Q7.6-48.2 10.8-50.1Q14-52 17.9-52.9Q21.8-53.7 25.7-53.7Q31.2-53.7 35.9-52Q40.6-50.2 43.8-46.4Q46.9-42.5 47.7-36.3L32.4-36.3Q32.1-38.3 30.1-39.5Q28.1-40.7 25.1-40.7Q24-40.7 22.9-40.5Q21.8-40.3 21-39.9Q20.1-39.5 19.6-38.8Q19-38.1 19-37.1Q19-36.4 19.5-35.6Q20-34.9 21-34.4Q22-33.8 23.5-33.4Q26.6-32.7 29.9-32.1Q33.1-31.5 36-30.8Q39.2-30 42.2-28.5Q45.2-27 47.2-24.2Q49.1-21.4 49.1-16.6Q49.1-11.6 47.1-8.2Q45-4.8 41.6-2.9Q38.2-1 34.2-0.1Q30.2 0.8 26.2 0.8M76.7 24.6Q70.7 24.6 64.9 23Q59.1 21.4 53.8 17.8L58.8 5Q61.8 7.1 66.2 8.7Q70.5 10.2 75.9 10.2Q83.5 10.2 86.7 6.8Q89.8 3.4 89.8-3.2L89.8-4.8Q88.1-2.7 85.7-1.5Q83.2-0.3 80.5 0.3Q77.8 0.8 75.1 0.8Q67.5 0.8 62.9-2.4Q58.3-5.6 56.2-11.2Q54.1-16.8 54.1-23.8L54.1-52.7L69.9-52.7L69.9-26.9Q69.9-24.8 70.2-22.5Q70.5-20.1 71.4-18.1Q72.3-16.1 74.3-14.9Q76.3-13.6 79.7-13.6Q84.2-13.6 86.3-15.8Q88.4-18 89.1-21.2Q89.7-24.5 89.7-27.8L89.7-52.7L105.6-52.7L105.6-10.1Q105.6-2.4 104.3 4Q102.9 10.3 99.7 14.9Q96.5 19.5 90.9 22.1Q85.3 24.6 76.7 24.6M128.7 0L112.8 0L112.8-52.7L127.5-52.7L128.4-47.3Q130.7-49.9 133.6-51.3Q136.4-52.7 139.3-53.2Q142.1-53.7 144.2-53.7Q151.7-53.7 156-50.4Q160.2-47 162-41.4Q163.8-35.8 163.8-29.1L163.8 0L148 0L148-27.4Q148-29.5 147.6-31.6Q147.2-33.6 146.3-35.4Q145.3-37.1 143.6-38.1Q141.9-39.2 139.2-39.2Q135.7-39.2 133.3-37.5Q130.9-35.8 129.8-33Q128.7-30.1 128.7-26.6L128.7 0M186.6 0L170.7 0L170.7-70.8L186.6-70.8L186.6-33.3L192.6-33.3L204.6-52.7L222.4-52.7L205.8-27.6L223.7 0L205.4 0L193.1-19.2L186.6-19.2';
const WORD_BOX = { x: 2.3, y: -70.8, width: 221.4, height: 95.4 };

function sheet(y, [tilt, skew], fill, w = 46, h = 15) {
  const points = [[-w + skew, -h - tilt], [w + skew, -h + tilt], [w - skew, h + tilt], [-w - skew, h - tilt]];
  return `<path fill="${fill}" d="M${points.map(([a, b]) => `${100 + a} ${y + b}`).join('L')}Z"/>`;
}
/** disegno in uno spazio 200x200, centrato su x=100 */
export function spike({ ink = COLORS.nero, sheets = [COLORS.giallo, COLORS.rosso, COLORS.bianco], small = false } = {}) {
  const w = small ? 5.5 : 3, ys = small ? [116, 74] : [128, 100, 72], top = small ? 16 : 20;
  const colors = small ? sheets.slice(1) : sheets;
  return `<ellipse cx="100" cy="166" rx="${small ? 50 : 44}" ry="${small ? 16 : 13}" fill="${ink}"/><path fill="${ink}" d="M${100 - w} ${ys[0]}h${2 * w}V166h-${2 * w}Z"/>` +
    ys.map((y, i) => sheet(y, small ? [[-8, -13], [7, 11]][i] : TILT[i], colors[i], small ? 56 : 46, small ? 22 : 15) +
      `<path fill="${ink}" d="M${100 - w} ${y}V${i < ys.length - 1 ? `${ys[i + 1]}H${100 + w}` : `${top + 11}L100 ${top}L${100 + w} ${top + 11}`}V${y}Z"/>`).join('');
}
export const svg = ([x, y, width, height], body, size = null) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${width} ${height}"${size ? ` width="${size}" height="${Math.round(size * height / width)}"` : ''} role="img" aria-label="synk">${body}</svg>`;

export const symbol = options => svg([34, 14, 132, 170], spike(options));
/** icona quadrata. sotto i 48 pixel serve la versione semplice: due foglietti, asta piu' spessa */
export function icon({ background = COLORS.verdeacqua, radius = 46, ...options } = {}) {
  const inner = options.small ? 'translate(-1 0) scale(1.01)' : 'translate(5 6) scale(.95)';
  return svg([0, 0, 200, 200], `<rect width="200" height="200" rx="${radius}" fill="${background}"/><g transform="${inner}">${spike(options)}</g>`);
}
export function wordmark({ ink = COLORS.nero, ...options } = {}) {
  return svg([34, 14, 398, 170], `${spike({ ink, ...options })}<path fill="${ink}" transform="translate(${190 - WORD_BOX.x} 140)" d="${WORD}"/>`);
}
