import test from 'node:test';
import assert from 'node:assert/strict';
import { matchProFromFreeText } from '../src/core/util/professional-matching.js';

const TEAM = [
  { name: 'Giulia Bianchi', email: 'g' }, { name: 'Marta Verdi', email: 'm' },
  { name: 'Diana', email: 'd' }, { name: 'Anna Maria Longo', email: 'a' },
];
const who = text => matchProFromFreeText(text, TEAM)?.name.split(' ')[0] ?? null;

const asked = {
  'con la Diana hai tempo mercoledì?': 'Diana', 'vorrei una piega con Marta venerdì alle 10': 'Marta',
  'Giulia': 'Giulia', 'giulia bianchi': 'Giulia', 'preferisco giulia grazie': 'Giulia', 'meglio con giulia': 'Giulia',
  'taglio domani alle 10 con giullia': 'Giulia', 'Marta ha posto sabato?': 'Marta', 'da Bianchi domani': 'Giulia',
  'taglio giulia domani alle 10': 'Giulia', 'con anna maria': 'Anna', 'vorrei Marta': 'Marta', 'con la marta per favore': 'Marta',
};
for (const [text, name] of Object.entries(asked)) test(`"${text}" chiede ${name}`, () => assert.equal(who(text), name));

for (const text of ['venerdì', 'facciamo venerdi alle 10', 'martedì', 'marzo va bene?', 'Lia Verdi', 'Marta Neri', 'Giulia Rossi',
  'sono Giulia Rossi, vorrei una piega', 'mi chiamo Marta', 'a nome di Diana Po', 'per mia figlia Giulia domani alle 10',
  'non avete niente la settimana prossima?', 'domani', 'manicure', 'Gaia Ro', 'una piega per mia mamma Diana', '']) {
  test(`"${text}" non chiede nessuno`, () => assert.equal(who(text), null));
}

test('due operatrici con lo stesso nome: non si indovina', () => {
  const twins = [{ name: 'Sara Po' }, { name: 'Sara Blu' }];
  assert.equal(matchProFromFreeText('con Sara', twins), null);
  assert.equal(matchProFromFreeText('con Sara Blu', twins).name, 'Sara Blu');
});
