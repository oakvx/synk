/** Rigenera il marchio in assets/: `node docs/brand/build.mjs`. Le immagini del README si aggiungono con --images. */
import fs from 'node:fs';
import { COLORS, icon, symbol, wordmark } from './mark.mjs';

const root = new URL('../../', import.meta.url);
const write = (name, content) => { fs.writeFileSync(new URL(name, root), content); console.log(name); };
const onDark = [COLORS.giallo, COLORS.rosso, COLORS.bianco], onWhite = [COLORS.giallo, COLORS.rosso, COLORS.verdeacqua];

write('assets/logo.svg', icon({ small: true }));
write('assets/icona.svg', icon());
write('assets/simbolo.svg', symbol());
write('assets/simbolo-su-nero.svg', symbol({ ink: COLORS.bianco, sheets: onDark }));
write('assets/synk.svg', wordmark());
write('assets/synk-su-bianco.svg', wordmark({ sheets: onWhite }));
write('assets/synk-su-nero.svg', wordmark({ ink: COLORS.bianco, sheets: onDark }));

if (process.argv.includes('--images')) await (await import('./images.mjs')).build(write);
