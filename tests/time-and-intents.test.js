import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTimeSmart} from '../src/core/util/date-time.js';
import {detectAppointmentIntent,wantsHuman,asksHours,asksAddress} from '../src/core/util/customer-intents.js';
import {italianHoliday,italianHolidays} from '../src/core/util/italian-holidays.js';

const TIMES={
  'alle 15':'15:00','domani alle 9':'09:00','alle 9 e mezza':'09:30','ore 9 e 30':'09:30','alle 9 e un quarto':'09:15',
  'alle 10 meno un quarto':'09:45','verso le 4':'16:00','alle 3 del pomeriggio':'15:00','alle 8 di sera':'20:00',
  'alle 7 di mattina':'07:00','le 11':'11:00','le 11 va bene':'11:00','facciamo 16':'16:00','per le 10:15':'10:15','10.30':'10:30',
  '10':'10:00','3':'15:00','15:30':'15:30','lunedì 18 gennaio alle 15':'15:00','il 13 alle 17':'17:00','alle 1530':'15:30',
  'dalle 14 alle 16':'14:00','mezzogiorno e mezza':'12:30',"all'una e mezza":'13:30','no alle 11':'11:00','ok 15:00':'15:00',
};
for(const [text,expected] of Object.entries(TIMES))test(`ora: "${text}" -> ${expected}`,()=>assert.equal(parseTimeSmart(text),expected));
for(const text of ['venerdì 15 gennaio','15/01','giovedì 14','13 gennaio 2027','tra 2 settimane','il 7','le 2 amiche','13.01','taglio','sì',''])
  test(`nessun orario in "${text}"`,()=>assert.equal(parseTimeSmart(text),null));

const INTENTS={
  'devo disdire':'cancel','vorrei disdire':'cancel','annulla':'cancel','annulla l\'appuntamento':'cancel','posso annullare quello di domani?':'cancel',
  'vorrei cancellare la prenotazione':'cancel','disdetta':'cancel','non posso più venire, vorrei disdire':'cancel',
  'devo spostare il mio appuntamento':'move','possiamo spostare a giovedì?':'move','modifica':'move','vorrei cambiare orario':'move',
  'possiamo rimandare?':'move','non riesco a venire domani':'cannot_come','non posso più venire':'cannot_come','ho avuto un imprevisto':'cannot_come',
  'cancella dati':null,'non voglio disdire':null,'vorrei una piega domani':null,'grazie in anticipo':null,'ciao':null,'prenota':null,
};
for(const [text,expected] of Object.entries(INTENTS))test(`intento: "${text}" -> ${expected}`,()=>assert.equal(detectAppointmentIntent(text),expected));
test('a metà prenotazione serve una frase esplicita',()=>{
  assert.equal(detectAppointmentIntent('annulla',{inFlow:true}),null);
  assert.equal(detectAppointmentIntent('non posso venire giovedì',{inFlow:true}),null);
  assert.equal(detectAppointmentIntent('devo disdire il mio appuntamento',{inFlow:true}),'cancel');
});
test('persona, orari e indirizzo',()=>{
  for(const text of ['posso parlare con una persona?','vorrei parlare con la titolare','operatore','mi passate un operatore'])assert.equal(wantsHuman(text),true,text);
  for(const text of ['vorrei prenotare con Giulia','ciao'])assert.equal(wantsHuman(text),false,text);
  for(const text of ['che orari fate?','a che ora chiudete il sabato?','siete aperti il 6 gennaio?','orari'])assert.equal(asksHours(text),true,text);
  for(const text of ['avete posto sabato?','a che ora posso venire?','vorrei prenotare, siete aperti sabato?'])assert.equal(asksHours(text),false,text);
  assert.equal(asksAddress('dove siete?'),true);
  assert.equal(asksAddress('indirizzo'),true);
});
test('feste nazionali, Pasqua mobile e 4 ottobre dal 2026',()=>{
  assert.equal(italianHoliday('2027-01-01'),'Capodanno');
  assert.equal(italianHoliday('2027-03-28'),'Pasqua');
  assert.equal(italianHoliday('2027-03-29'),'Lunedì dell’Angelo');
  assert.equal(italianHoliday('2026-04-06'),'Lunedì dell’Angelo');
  assert.equal(italianHoliday('2025-10-04'),null);
  assert.equal(italianHoliday('2027-10-04'),'San Francesco');
  assert.equal(italianHoliday('2027-01-02'),null);
  assert.equal(italianHolidays(2027,2027).length,13);
});
