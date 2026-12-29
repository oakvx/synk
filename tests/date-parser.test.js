import test from 'node:test';
import assert from 'node:assert/strict';
import {parseUnifiedDate,findDateMismatch} from '../src/core/util/date-parser.js';

// martedi 29 dicembre 2026, ore 15:30 locali
const now=new Date(2026,11,29,15,30);
const day=d=>d&&`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

const CASES={
  // la data scritta vince sul giorno della settimana
  'mercoledì 13 gennaio':'2027-01-13','venerdì 15 gennaio 2027':'2027-01-15','lunedì 18/01':'2027-01-18',
  'martedì 13 gennaio alle 10':'2027-01-13','13 gennaio':'2027-01-13','13/1':'2027-01-13','13-01-2027':'2027-01-13',
  '13.1':'2027-01-13','2027-01-13':'2027-01-13','15 1':'2027-01-15','il primo febbraio':'2027-02-01',
  'quindici gennaio':'2027-01-15','gennaio 15':'2027-01-15','1° marzo':'2027-03-01','28 dicembre':'2027-12-28',
  // abbreviazioni ambigue
  '15 mar':'2027-03-15','mar 5':'2027-01-05','mar':'2027-01-05',
  // giorno della settimana + numero
  'sabato 23':'2027-01-23','giovedì 7 alle 15':'2027-01-07',
  // un orario non e' un giorno del mese
  'martedì alle 15':'2027-01-05','vorrei un taglio martedì alle 15':'2027-01-05','martedì ore 9':'2027-01-05',
  'martedì 10.30':'2027-01-05','martedì 15:30':'2027-01-05','giovedì verso le 11/12':'2026-12-31',
  'il 7 alle 10':'2027-01-07','sabato per le 9':'2027-01-02','venerdì dopo le 17':'2027-01-01',
  // relativi
  'oggi':'2026-12-29','domani mattina':'2026-12-30','dopodomani':'2026-12-31','dopo domani alle 9':'2026-12-31',
  'tra 3 giorni':'2027-01-01','fra una settimana':'2027-01-05','tra due settimane':'2027-01-12',
  // settimana prossima = la settimana di calendario dopo questa
  'lunedì prossimo':'2027-01-04','venerdì prossimo':'2027-01-08','giovedì della settimana prossima':'2027-01-07',
  'la prossima settimana venerdì':'2027-01-08','settimana prossima':'2027-01-04',
  // senza qualificatori
  'lunedì':'2027-01-04','sabato mattina':'2027-01-02','martedì':'2027-01-05','il 7':'2027-01-07','31':'2026-12-31',
  // refusi comuni
  'mercoldi':'2026-12-30','govedi':'2026-12-31','vennerdi alle 10':'2027-01-01',
};
for(const [text,expected] of Object.entries(CASES))
  test(`data: "${text}" -> ${expected}`,()=>assert.equal(day(parseUnifiedDate(text,now)),expected));

for(const text of ['alle 15','15:30','10.30','verso le 11','ciao','taglio e piega','32 gennaio','30/02/2027','',null])
  test(`nessuna data in ${JSON.stringify(text)}`,()=>assert.equal(parseUnifiedDate(text,now),null));

test('chiede solo quando giorno e data si contraddicono',()=>{
  assert.equal(findDateMismatch('mercoledì 13 gennaio',now),null);
  assert.equal(findDateMismatch('sabato 23',now),null);
  assert.equal(findDateMismatch('martedì alle 15',now),null);
  assert.equal(findDateMismatch('15 mar',now),null);
  const clash=findDateMismatch('martedì 13 gennaio',now);
  assert.equal(day(clash.byDate),'2027-01-13');
  assert.equal(day(clash.byWeekday),'2027-01-12');
});
test('una data passata resta passata se l\'anno è scritto',()=>
  assert.equal(day(parseUnifiedDate('10/12/2026',now)),'2026-12-10'));
