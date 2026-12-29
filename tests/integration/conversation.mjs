import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openSalon, GIULIA, MARTA, SALON, NOW } from './salon.mjs';

let salon;
before(async () => { salon = await openSalon(); });
beforeEach(async () => { salon.setTime(NOW); await salon.reset(); });
after(async () => { await salon.close(); });

const booked = async () => (await salon.appointments()).map(a => `${a.at} ${a.services} ${a.pro.split(' ')[0]} ${a.status}`);

test('una frase completa arriva alla conferma senza menu', async () => {
  const anna = salon.person();
  assert.match(await anna.say('ciao vorrei un taglio martedì alle 15'), /nome e cognome/i);
  const recap = await anna.say('Anna Neri');
  assert.match(recap, /Riepilogo/);
  assert.match(recap, /martedì 5 gennaio.*15:00/i);
  assert.deepEqual(await booked(), [], 'niente in agenda prima del sì');
  assert.match(await anna.say('sì'), /Prenotazione confermata[\s\S]*Via Prova 1/);
  assert.deepEqual(await booked(), ['2027-01-05 15:00 Taglio donna Giulia confirmed']);
  assert.equal([...salon.calendar.events.values()][0].calendarId, GIULIA, 'evento sul calendario di chi lavora');
});

test('giorno della settimana e data: vince la data scritta', async () => {
  const p = salon.person();
  await p.say('prenota', 'manicure');
  assert.match(await p.say('mercoledì 13 gennaio'), /13 gennaio/);
  await p.say('10:00');
  assert.match(await p.say('Maria Rossi'), /13 gennaio/);
  await p.say('ok');
  assert.match((await booked())[0], /^2027-01-13 10:00 Manicure/);
});

test('giorno e data in contraddizione: chiede', async () => {
  const p = salon.person();
  const answer = await p.say('vorrei una manicure martedì 13 gennaio alle 10');
  assert.match(answer, /non coincidono/);
  assert.match(await p.say('2'), /nome e cognome/i);
  assert.match(await p.say('Eva Blu'), /martedì 12 gennaio/i);
});

test('un trattamento da 45 minuti si prenota alle 10:00', async () => {
  const p = salon.person();
  await p.say('vorrei un taglio il 12 gennaio alle 10', 'Lia Verdi', 'sì');
  assert.match((await booked())[0], /^2027-01-12 10:00 Taglio donna/);
});

test('fascia oraria: propone solo il pomeriggio', async () => {
  const answer = await salon.person().say('avete posto giovedì 7 gennaio pomeriggio per una manicure?');
  assert.match(answer, /Pomeriggio/);
  assert.doesNotMatch(answer, /Mattina/);
});

test('festivi e chiusure: Capodanno ed Epifania non si prenotano', async () => {
  const p = salon.person();
  assert.match(await p.say('vorrei una piega venerdì 1 gennaio alle 10'), /siamo chiusi/i);
  assert.match(await p.say('6 gennaio'), /chiusi/i);
  assert.match(await p.say('siete aperti il 6 gennaio?'), /chiusi/i);
});

test('un impegno su Google blocca quell’orario, quello del salone blocca tutte', async () => {
  salon.calendar.block(GIULIA, '2027-01-12T10:00:00+01:00', '2027-01-12T11:00:00+01:00');
  salon.calendar.block(SALON, '2027-01-12T15:00:00+01:00', '2027-01-12T16:00:00+01:00');
  assert.match(await salon.person().say('vorrei un taglio il 12 gennaio alle 10'), /Alle 10:00 non c'è posto/);
  assert.match(await salon.person().say('vorrei una manicure il 12 gennaio alle 15'), /Alle 15:00 non c'è posto/);
  const p = salon.person();
  await p.say('vorrei una manicure il 12 gennaio alle 10', 'Rita Neri', 'sì');
  assert.deepEqual(await booked(), ['2027-01-12 10:00 Manicure Marta confirmed']);
});

test('due clienti allo stesso orario vanno a due persone diverse, la terza no', async () => {
  for (const name of ['Ada Uno', 'Bea Due']) await salon.person().say('manicure il 12 gennaio alle 10', name, 'sì');
  assert.deepEqual((await salon.appointments()).map(a => a.pro).sort(), ['Giulia Bianchi', 'Marta Verdi']);
  assert.match(await salon.person().say('manicure il 12 gennaio alle 10'), /Alle 10:00 non c'è posto/);
});

test('orario preso da Google fra il riepilogo e il sì', async () => {
  const p = salon.person();
  await p.say('vorrei un taglio il 12 gennaio alle 10', 'Ida Rosa');
  salon.calendar.block(GIULIA, '2027-01-12T10:00:00+01:00', '2027-01-12T11:00:00+01:00');
  salon.gcal.clearBusyCache();
  assert.match(await p.say('sì'), /è stato preso/);
  assert.deepEqual(await booked(), []);
  assert.match(await p.say('11:00'), /Riepilogo/);
});

test('Google non risponde: nessun orario inventato e la conversazione riprende', async () => {
  const p = salon.person();
  salon.calendar.offline(true);
  assert.match(await p.say('vorrei un taglio il 12 gennaio alle 10'), /non riesco a leggere l'agenda/);
  assert.deepEqual(await booked(), []);
  salon.calendar.offline(false);
  assert.match(await p.say('vorrei un taglio il 12 gennaio alle 10'), /nome e cognome/i);
});

test('assenza e giorno libero valgono solo per quei giorni', async () => {
  await salon.db.query(`INSERT INTO professional_time_off(professional_id,start_day,end_day)
    SELECT professional_id,'2027-01-11','2027-01-15' FROM professionals WHERE full_name LIKE 'Giulia%'`);
  await salon.db.query(`INSERT INTO professional_unavailable_weekdays(professional_id,weekday)
    SELECT professional_id,4 FROM professionals WHERE full_name LIKE 'Giulia%'`);
  await salon.refresh();
  const slots = async day => (await salon.core.fetchSlots({ service: 'Taglio donna', day })).length;
  assert.equal(await slots(new Date(2027, 0, 12, 12)), 0, 'in ferie');
  assert.ok(await slots(new Date(2027, 0, 19, 12)) > 5, 'tornata');
  assert.equal(await slots(new Date(2027, 0, 21, 12)), 0, 'giovedì libero');
});

test('disdire: capisce, chiede conferma, toglie da PostgreSQL e da Google', async () => {
  const p = salon.person();
  await p.say('manicure il 12 gennaio alle 10', 'Rosa Viola', 'sì');
  assert.equal(salon.calendar.events.size, 1);
  assert.match(await p.say('devo disdire'), /Vuoi disdire[\s\S]*12 gennaio/);
  assert.match(await p.say('sì'), /ho disdetto/);
  assert.match((await booked())[0], /annullato|cancelled/);
  assert.equal(salon.calendar.events.size, 0);
  assert.match(await p.say('annulla'), /Non trovo appuntamenti/);
});

test('"annulla" da solo riguarda l’appuntamento, a metà prenotazione solo la richiesta', async () => {
  const p = salon.person();
  await p.say('manicure il 12 gennaio alle 10', 'Rosa Viola', 'sì');
  assert.match(await p.say('annulla'), /Vuoi disdire/);
  assert.match(await p.say('no'), /Il tuo appuntamento/);
  await p.say('6', 'prenota');
  assert.match(await p.say('annulla'), /annullata|non ho prenotato/i);
  assert.match((await booked())[0], /confirmed/);
});

test('imprevisto: propone spostamento, sposta davvero, anche su Google', async () => {
  const p = salon.person();
  await p.say('taglio il 12 gennaio alle 10', 'Sara Bruni', 'sì');
  assert.match(await p.say('non riesco più a venire'), /Nessun problema[\s\S]*Cambia giorno/);
  await p.say('1');
  assert.match(await p.say('giovedì 14 gennaio'), /14 gennaio/);
  assert.match(await p.say('alle 9 e mezza'), /spostato/);
  assert.match((await booked())[0], /^2027-01-14 09:30/);
  assert.equal(new Date([...salon.calendar.events.values()][0].start.dateTime).toISOString(), '2027-01-14T08:30:00.000Z');
});

test('si può spostare di mezz’ora sopra il proprio orario', async () => {
  const p = salon.person();
  await p.say('taglio il 12 gennaio alle 10', 'Sara Bruni', 'sì');
  await p.say('devo spostare il mio appuntamento', '2');
  assert.match(await p.say('10:30'), /spostato/);
  assert.match((await booked())[0], /^2027-01-12 10:30/);
});

test('cambio di professionista: l’evento cambia calendario', async () => {
  const p = salon.person();
  await p.say('manicure con Giulia il 12 gennaio alle 10', 'Tea Moro', 'sì');
  assert.equal([...salon.calendar.events.values()][0].calendarId, GIULIA);
  await p.say('modifica', '3');
  await p.say('Marta');
  assert.match((await booked())[0], /Marta/);
  assert.equal([...salon.calendar.events.values()][0].calendarId, MARTA);
  assert.equal((await salon.appointments())[0].calendar, MARTA);
});

test('con più appuntamenti sceglie in base alla data scritta', async () => {
  const p = salon.person();
  await p.say('manicure il 12 gennaio alle 10', 'Zoe Gialli', 'sì');
  await p.say('piega il 14 gennaio alle 11', 'sì');
  assert.match(await p.say('vorrei disdire'), /Quale appuntamento/);
  assert.match(await p.say('2'), /Vuoi disdire[\s\S]*14 gennaio/);
  await p.say('no', '6');
  assert.match(await p.say('disdire quello del 12 gennaio'), /Vuoi disdire[\s\S]*12 gennaio/);
});

test('chi è già cliente non riscrive il nome e può cambiarlo nel riepilogo', async () => {
  const p = salon.person();
  await p.say('manicure il 12 gennaio alle 10', 'Zoe Gialli', 'sì');
  assert.match(await p.say('vorrei una piega il 14 gennaio alle 11'), /Riepilogo[\s\S]*Zoe Gialli/);
  assert.match(await p.say('a nome di Lara Gialli'), /Riepilogo[\s\S]*Lara Gialli/);
});

test('dal riepilogo si cambiano ora e giorno senza ricominciare', async () => {
  const p = salon.person();
  await p.say('taglio il 12 gennaio alle 10', 'Nora Blu');
  assert.match(await p.say('no, meglio alle 11'), /Riepilogo[\s\S]*12 gennaio.*11:00/i);
  assert.match(await p.say('facciamo giovedì 14 gennaio'), /14 gennaio.*11:00/i);
  await p.say('perfetto');
  assert.match((await booked())[0], /^2027-01-14 11:00/);
});

test('una disdetta non tocca gli appuntamenti modificati nel frattempo dalla dashboard', async () => {
  const anna = salon.person(), bea = salon.person();
  await anna.say('taglio il 12 gennaio alle 9', 'Anna Neri', 'sì');
  await bea.say('manicure il 13 gennaio alle 9', 'Bea Bianchi', 'sì');
  // la receptionist sposta Anna; la copia in memoria del bot e' ancora vecchia
  await salon.db.query(`UPDATE appointments SET start_time='2027-01-12T15:00+01',end_time='2027-01-12T16:15+01' WHERE appointment_id=1`);
  await salon.db.query(`INSERT INTO appointment_services(appointment_id,service_id,duration_min,sort_order)
    SELECT 1,service_id,30,1 FROM services WHERE service_name='Piega'`);
  await bea.say('devo disdire', 'sì');
  const [a] = await salon.appointments();
  assert.deepEqual([a.at, a.services, a.minutes, a.calendar], ['2027-01-12 15:00', 'Taglio donna + Piega', 75, GIULIA]);
});

test('non si vedono gli appuntamenti di un numero che finisce uguale', async () => {
  await salon.person('393331234567').say('manicure il 12 gennaio alle 10', 'Vera Uno', 'sì');
  assert.match(await salon.person('393991234567').say('devo disdire'), /Non trovo appuntamenti/);
});

test('taglio e piega insieme: un solo blocco, una sola persona', async () => {
  const p = salon.person();
  assert.match(await p.say('vorrei prenotare taglio e piega per martedì 12 gennaio alle 15'), /nome e cognome/i);
  assert.match(await p.say('Gaia Neri'), /Taglio donna \+ Piega[\s\S]*martedì 12 gennaio alle 15:00/);
  assert.match(await p.say('sì'), /Prenotazione confermata/);
  const [a] = await salon.appointments();
  assert.deepEqual([a.at, a.services, a.minutes, a.pro, a.calendar], ['2027-01-12 15:00', 'Taglio donna + Piega', 75, 'Giulia Bianchi', GIULIA]);
  assert.match(await p.say('devo disdire'), /Taglio donna \+ Piega/);
});

test('taglio e piega dal menu dei trattamenti, senza data', async () => {
  const p = salon.person();
  await p.say('prenota');
  assert.match(await p.say('taglio e piega'), /Che giorno/);
  assert.match(await p.say('giovedì 14 gennaio'), /orari liberi/);
  assert.match(await p.say('10:30'), /nome e cognome/i);
});

test('prezzi, orari, indirizzo e persona', async () => {
  const p = salon.person();
  assert.match(await p.say('quanto costa la piega?'), /20/);
  assert.match(await p.say('che orari fate?'), /Lunedì/);
  assert.match(await p.say('a che ora chiudete il sabato?'), /13:00/);
  assert.match(await p.say('dove siete?'), /Via Prova 1/);
  assert.match(await p.say('posso parlare con una persona?'), /Ho avvisato/);
  assert.equal(await p.say('ci sei?'), '', 'il bot tace');
  assert.equal((await salon.db.query('SELECT requested_by_client FROM chat_handoffs')).rows[0].requested_by_client, true);
});

test('una domanda a metà prenotazione non fa perdere il filo', async () => {
  const p = salon.person();
  await p.say('prenota', 'manicure', 'Lea Riva');
  assert.match(await p.say('dove siete?'), /Via Prova 1[\s\S]*giorno/);
  assert.match(await p.say('12 gennaio'), /orari liberi/);
});

test('promemoria: una volta sola, recuperato dopo uno spegnimento, mai di notte', async () => {
  const p = salon.person();
  await p.say('manicure il 12 gennaio alle 9', 'Mia Rossi', 'sì');
  const remind = async (d, h, m = 0) => { salon.setTime(new Date(2027, 0, d, h, m)); await salon.refresh(); salon.outbox.length = 0;
    await salon.core.remind24hTick(salon.send); await salon.core.confirmAppointmentsTick(salon.send); return salon.outbox.map(x => x.body); };
  assert.deepEqual(await remind(10, 9), []);
  const first = await remind(11, 17, 40); // il PC era spento alle 9
  assert.equal(first.length, 1);
  assert.match(first[0], /Ciao Mia, ti aspettiamo \*domani alle 09:00\*/);
  assert.deepEqual(await remind(11, 18), []);
  assert.deepEqual(await remind(12, 6), [], 'alle 6 si dorme');
  assert.match((await remind(12, 8, 5))[0], /oggi alle 09:00/);
  assert.deepEqual(await remind(12, 8, 20), []);
});

test('un promemoria non consegnato resta da inviare', async () => {
  await salon.person().say('manicure il 12 gennaio alle 9', 'Mia Rossi', 'sì');
  salon.setTime(new Date(2027, 0, 11, 10)); await salon.refresh();
  assert.equal(await salon.core.remind24hTick(async () => ''), 0);
  assert.equal(await salon.core.remind24hTick(salon.send), 1);
});

test('il nome si chiede per ultimo: prima giorno e ora', async () => {
  const p = salon.person();
  await p.say('prenota');
  assert.match(await p.say('piega'), /che giorno/i);
  assert.match(await p.say('martedì'), /orari liberi/);
  assert.match(await p.say('alle 11'), /nome e cognome/i);
  assert.match(await p.say('Ugo Re'), /Riepilogo[\s\S]*11:00/);
});

test('trattamento sconosciuto: rimostra la lista, sempre la stessa', async () => {
  const p = salon.person();
  const first = await p.say('prenota');
  const again = await p.say('pulizia viso');
  assert.match(again, /non (?:lo )?(?:facciamo|trovo)/i);
  assert.ok(again.endsWith(first.slice(first.indexOf('1)'))), again);
});

test('"il prima possibile" è una disponibilità, non un’urgenza', async () => {
  const p = salon.person();
  assert.match(await p.say('vorrei un appuntamento il prima possibile'), /1\)/);
  const slots = await p.say('taglio');
  assert.match(slots, /martedì 29 dicembre, orari liberi[\s\S]*16:00/i, 'il salone è ancora aperto oggi');
  assert.doesNotMatch(slots, /urgente/);
});

test('dal riepilogo "orario" riapre gli orari dello stesso giorno', async () => {
  const p = salon.person();
  await p.say('taglio venerdì 15 gennaio alle 9', 'Mara Po');
  assert.match(await p.say('orario'), /15 gennaio[\s\S]*orari liberi/i);
  assert.match(await p.say('14'), /Riepilogo[\s\S]*15 gennaio[\s\S]*14:00/);
  await p.say('si');
  assert.match((await booked())[0], /^2027-01-15 14:00/);
});

test('errori di battitura comuni nelle disdette', async () => {
  const p = salon.person();
  await p.say('manicure 12 gennaio alle 10', 'Pia Re', 'si');
  assert.match(await p.say('vorrei anulare'), /12 gennaio/);
});

test('"cambia orario" va dritto agli orari', async () => {
  const p = salon.person();
  await p.say('manicure sabato 30 gennaio alle 9', 'Pia Re', 'si');
  assert.match(await p.say('cambia orario'), /30 gennaio[\s\S]*orari/i);
  await p.say('10');
  assert.match((await booked())[0], /^2027-01-30 10:00/);
});

test('prezzi di due trattamenti insieme', async () => {
  const answer = await salon.person().say('quanto costano taglio e piega?');
  assert.match(answer, /35€/); assert.match(answer, /20€/);
});

test('"avete posto oggi?" e poi il trattamento: mostra gli orari di oggi', async () => {
  const p = salon.person();
  assert.match(await p.say('avete posto oggi?'), /1\)/);
  assert.match(await p.say('manicure'), /29 dicembre[\s\S]*orari liberi/i);
});

test('chiesto il prezzo, giorno e ora bastano per prenotare quel trattamento', async () => {
  const p = salon.person();
  await p.say('quanto dura la piega');
  assert.match(await p.say('domani alle 10'), /nome e cognome/i);
  assert.match(await p.say('Eva Lo'), /Piega[\s\S]*30 dicembre alle 10:00/);
});

test('giorno e ora senza trattamento: chiede solo il trattamento e non perde l’ora', async () => {
  const p = salon.person();
  const answer = await p.say('sabato alle 10');
  assert.match(answer, /2 gennaio alle 10:00[\s\S]*1\)/i);
  assert.doesNotMatch(answer, /Ho capito così|Professionista/);
  assert.match(await p.say('piega'), /nome e cognome/i);
  assert.match(await p.say('Zoe Mai'), /Piega[\s\S]*2 gennaio alle 10:00/);
});

test('cambiando ora dal riepilogo può cambiare anche chi la fa', async () => {
  await salon.person().say('taglio oggi alle 17', 'Anna Neri', 'si'); // Giulia occupata 17:00-17:45
  const p = salon.person();
  assert.match(await p.say('manicure oggi alle 16:30', 'Gio Bo'), /Giulia/);
  await p.say('orario');
  assert.match(await p.say('17'), /Riepilogo[\s\S]*17:00.*Marta/);
});

test('"sposta a domani" a metà prenotazione cambia il giorno', async () => {
  const p = salon.person();
  await p.say('piega giovedì 7 gennaio');
  assert.match(await p.say('sposta a venerdì 8'), /8 gennaio, orari liberi/i);
});

test('"riepilogo" a metà prenotazione dice dove siamo', async () => {
  const p = salon.person();
  await p.say('piega giovedì 7 gennaio');
  const answer = await p.say('riepilogo');
  assert.match(answer, /Piega[\s\S]*7 gennaio/);
  assert.match(answer, /orari liberi/);
});

test('orari chiesti insieme a un trattamento: il trattamento resta', async () => {
  const p = salon.person();
  assert.match(await p.say('Ciao, siete aperti sabato? vorrei un taglio per mia figlia'), /09:00-13:00/);
  assert.match(await p.say('sabato alle 10'), /nome e cognome/i);
});

test('la cliente si chiama come chi lavora in salone', async () => {
  const p = salon.person(); // Marta non fa il taglio
  await p.say('Salve avrei bisogno di un taglio, quando ci sarebbe posto?', 'venerdì 8', '15');
  assert.match(await p.say('Marta Verdini'), /Riepilogo[\s\S]*con Giulia Bianchi[\s\S]*A nome di Marta Verdini/);
  const q = salon.person();
  await q.say('taglio venerdì 8 gennaio alle 10');
  assert.match(await q.say('Lia Verdi'), /Riepilogo[\s\S]*con Giulia Bianchi[\s\S]*A nome di Lia Verdi/);
});

test('dal riepilogo si può chiedere un’altra persona', async () => {
  const p = salon.person();
  assert.match(await p.say('piega con Marta sabato 9 gennaio alle 10', 'Ada Po'), /con Marta/);
  assert.match(await p.say('no, con Giulia'), /Riepilogo[\s\S]*10:00.* con Giulia/);
});

test('"sabato 10" è un orario quando il 10 non è sabato', async () => {
  const p = salon.person();
  assert.match(await p.say('manicure sabato 10'), /nome e cognome/i);
  assert.match(await p.say('Lu Ca'), /sabato 2 gennaio alle 10:00/i);
});

test('la domanda su giorno e data non intrappola', async () => {
  const p = salon.person();
  assert.match(await p.say('manicure martedì 13 gennaio'), /non coincidono/);
  await p.say('boh');
  assert.match(await p.say('non lo so'), /che giorno/i);
});

test('giorno chiuso anche nello step del giorno: propone il primo utile', async () => {
  const p = salon.person();
  await p.say('prenota', 'taglio');
  assert.match(await p.say('venerdì'), /Venerdì 1 gennaio siamo chiusi\. Il primo giorno utile è sabato 2 gennaio/);
});

test('"che appuntamenti ho?" li elenca', async () => {
  const p = salon.person();
  assert.match(await p.say('che appuntamenti ho?'), /Non trovo appuntamenti/);
  await p.say('piega sabato 9 gennaio alle 10', 'Ada Po', 'si');
  assert.match(await p.say('quando ho l’appuntamento?'), /9 gennaio alle 10:00/);
});

test('due persone nella stessa richiesta: lo dice e prende la prima', async () => {
  assert.match(await salon.person().say('vorrei una piega per me e mia sorella domani alle 10'), /uno alla volta[\s\S]*nome e cognome/i);
});

test('durata per operatrice e pausa di pulizia contano negli orari e in agenda', async () => {
  await salon.db.query("UPDATE public.services SET buffer_after_min=15 WHERE service_name='Manicure'");
  await salon.db.query(`INSERT INTO public.professional_service_durations(professional_id,service_id,duration_min)
    SELECT p.professional_id, s.service_id, 60 FROM public.professionals p, public.services s
    WHERE p.full_name='Marta Verdi' AND s.service_name='Manicure'`);
  await salon.refresh();
  try {
    const day = new Date(2027, 0, 9, 12); // sabato, 9-13
    const slots = await salon.core.fetchSlots({ service: 'Manicure', day, wantDetail: true });
    const last = name => slots.filter(slot => slot.pros.some(p => p.name === name)).at(-1).time;
    assert.equal(last('Giulia Bianchi'), '12:00', '30+15 minuti');
    assert.equal(last('Marta Verdi'), '11:30', '60+15 minuti');
    await salon.person().say('manicure con Marta sabato 9 gennaio alle 11:30', 'Ida Po', 'si');
    const event = [...salon.calendar.events.values()][0];
    assert.equal((Date.parse(event.end.dateTime) - Date.parse(event.start.dateTime)) / 60000, 75);
  } finally {
    await salon.db.query('UPDATE public.services SET buffer_after_min=0');
    await salon.db.query('DELETE FROM public.professional_service_durations');
    await salon.refresh();
  }
});

test('lista d’attesa: "sì" al posto liberato avvia la prenotazione di quel posto', async () => {
  const { addToWaitlist, offerVerifiedSlot, listWaitlist } = await import('../../src/services/waitlist/waitlist.js');
  const id = async (table, column, name) => Number((await salon.db.query(`SELECT ${column}_id AS id FROM public.${table} WHERE ${column === 'service' ? 'service' : 'full'}_name=$1`, [name])).rows[0].id);
  const [service, giulia] = [await id('services', 'service', 'Manicure'), await id('professionals', 'professional', 'Giulia Bianchi')];
  const p = salon.person();
  const { italianHoliday } = await import('../../src/core/util/italian-holidays.js');
  // Le scadenze le controlla PostgreSQL con l'orologio vero: per una volta lo usa anche il bot
  salon.setTime(new Date(performance.timeOrigin + performance.now()));
  const slot = new Date(Date.now() + 20 * 86_400_000); slot.setHours(10, 0, 0, 0);
  while ([0, 6].includes(slot.getDay()) || italianHoliday(slot.toISOString().slice(0, 10))) slot.setDate(slot.getDate() + 1);
  await addToWaitlist(salon.db, { chatId: p.chatId, consent: true, serviceId: service, earliestAt: new Date(slot - 86_400_000), latestAt: new Date(+slot + 86_400_000) });
  assert.equal((await listWaitlist(salon.db)).length, 1);
  await offerVerifiedSlot({ db: salon.db, start: slot.toISOString(), end: new Date(+slot + 1_800_000).toISOString(), professionalId: giulia, serviceId: service,
    verifyAvailability: async () => true, notify: salon.send });
  assert.match(salon.outbox.at(-1).body, /Si è liberato un posto per \*Manicure\*[\s\S]*alle 10:00/);
  assert.match(await p.say('sì grazie'), /nome e cognome/i);
  assert.match(await p.say('Ada Po'), /Manicure[\s\S]*alle 10:00/);
  assert.equal((await listWaitlist(salon.db)).length, 0);
});

test('ogni messaggio della cliente resta leggibile in dashboard, anche con il bot in pausa', async () => {
  const { listMessages, listChats } = await import('../../src/services/salon-operations.js');
  const p = salon.person();
  await p.say('dove siete?', 'vorrei parlare con una persona', 'è per un matrimonio, siamo in sei', 'taglio e piega domani alle 10');
  const incoming = (await listMessages(salon.db, p.chatId)).filter(m => m.direction === 'in').map(m => m.body);
  assert.deepEqual(incoming, ['dove siete?', 'vorrei parlare con una persona', 'è per un matrimonio, siamo in sei', 'taglio e piega domani alle 10']);
  const chat = (await listChats(salon.db)).find(row => row.chatId === p.chatId);
  assert.equal(chat.wantsHuman, true);
  assert.equal(chat.preview, 'taglio e piega domani alle 10');
});

test('si può rispondere dopo ore: la prenotazione riprende da dove era', async () => {
  const p = salon.person();
  await p.say('piega giovedì 7 gennaio alle 10');
  salon.tick(3 * 3_600_000);
  assert.match(await p.say('Ada Po'), /Riepilogo[\s\S]*7 gennaio alle 10:00/);
  await p.say('si');
  assert.match((await booked())[0], /^2027-01-07 10:00/);
});

test('se intanto il posto è andato lo dice e propone gli altri', async () => {
  const slow = salon.person();
  await slow.say('manicure con Marta giovedì 7 gennaio alle 10', 'Lea Lenta');
  salon.tick(2 * 3_600_000);
  await salon.person().say('manicure con Marta giovedì 7 gennaio alle 10', 'Eva Svelta', 'si');
  assert.match(await slow.say('si'), /appena preso[\s\S]*orari liberi/);
  assert.equal((await booked()).length, 1);
});

test('il giorno dopo si riparte, ma il nuovo messaggio non va perso', async () => {
  const p = salon.person();
  await p.say('piega giovedì 7 gennaio alle 10');
  salon.tick(20 * 3_600_000);
  assert.match(await p.say('manicure venerdì 8 gennaio alle 11'), /nome e cognome/i);
  assert.match(await p.say('Ada Po'), /Manicure[\s\S]*8 gennaio alle 11:00/);
});

test('i messaggi non hanno doppi spazi né righe che iniziano con uno spazio', async () => {
  const p = salon.person();
  await p.say('ciao', 'aiuto', 'prenota', 'manicure', 'Lea Riva', '12 gennaio', '10', 'sì', 'modifica', '6', 'info');
  for (const { body } of salon.outbox) assert.doesNotMatch(body, /(^|\n) |\S {2,}/, body);
});

/** La dashboard vista dal bot: stessa API, stesso database, WhatsApp finto. */
async function openPanel() {
  const { createAdminApp } = await import('../../src/services/admin-server.js');
  const token = 'x'.repeat(40);
  const state = { dbPool: salon.db, online: true };
  const server = createAdminApp(state, { sendText: salon.client.sendText }, { token }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const call = async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: body ? 'POST' : 'GET',
      headers: { 'X-Admin-Token': token, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: response.status, ...await response.json() };
  };
  return { state, call, close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }) };
}

test('con l’approvazione accesa il posto è tenuto, e il cliente sa che manca un sì', async t => {
  process.env.BOOKING_APPROVAL = '1';
  const panel = await openPanel();
  t.after(async () => { delete process.env.BOOKING_APPROVAL; await panel.close(); });
  const p = salon.person();
  const answer = await p.say('vorrei un taglio martedì alle 15', 'Anna Neri', 'sì');
  assert.match(answer, /Richiesta segnata/);
  assert.doesNotMatch(answer, /Prenotazione confermata|Ci trovi/);
  assert.deepEqual(await booked(), ['2027-01-05 15:00 Taglio donna Giulia pending']);
  assert.match(await p.say('quando ho l’appuntamento?'), /da confermare/);
  assert.match(await salon.person().say('vorrei un taglio martedì 5 gennaio alle 15'), /Alle 15:00|occupat|liberi|preso/i, 'il posto non si propone a un altro');

  const [{ id }] = await salon.appointments();
  assert.equal((await panel.call('/api/appointments/notify', { id: Number(id), kind: 'accepted' })).status, 409, 'non si dice "confermato" se non lo è');
  await salon.db.query("UPDATE appointments SET status='confirmed' WHERE appointment_id=$1", [id]);
  assert.deepEqual(await panel.call('/api/appointments/notify', { id: Number(id), kind: 'accepted' }), { status: 200, ok: true, recorded: true });
  assert.equal(salon.outbox.at(-1).to, p.chatId);
  assert.match(salon.outbox.at(-1).body, /Ciao Anna, è confermato: ti aspettiamo \*martedì 5 gennaio alle 15:00\* per Taglio donna con Giulia Bianchi/);
  await salon.db.query("UPDATE appointments SET status='cancelled' WHERE appointment_id=$1", [id]);
  await panel.call('/api/appointments/notify', { id: Number(id), kind: 'declined' });
  assert.match(salon.outbox.at(-1).body, /non riusciamo a tenere/);
  panel.state.online = false;
  assert.equal((await panel.call('/api/appointments/notify', { id: Number(id), kind: 'cancelled' })).error, 'client_not_ready');
});

test('approvazione anche per più servizi insieme, e nessun promemoria finché non è confermato', async t => {
  process.env.BOOKING_APPROVAL = '1';
  t.after(() => { delete process.env.BOOKING_APPROVAL; });
  const p = salon.person();
  assert.match(await p.say('vorrei taglio e piega martedì alle 15', 'Eva Blu', 'sì'), /Richiesta segnata/);
  assert.deepEqual(await booked(), ['2027-01-05 15:00 Taglio donna + Piega Giulia pending']);
  salon.setTime(new Date(2027, 0, 4, 15, 30));
  await salon.refresh();
  assert.equal(await salon.core.remind24hTick(salon.send), 0);
  await salon.db.query("UPDATE appointments SET status='confirmed'");
  await salon.refresh();
  assert.equal(await salon.core.remind24hTick(salon.send), 1);
});

test('il flusso dal vivo porta solo le novità: messaggi in ordine, prenotazioni, agenda cambiata', async t => {
  const panel = await openPanel();
  t.after(() => panel.close());
  const start = await panel.call('/api/live');
  assert.deepEqual([start.messages, start.bookings, start.changed], [[], [], false]);
  const p = salon.person();
  await p.say('vorrei un taglio martedì alle 15', 'Anna Neri', 'sì');
  const news = await panel.call(`/api/live?after=${start.cursor}`);
  assert.equal(news.changed, true);
  assert.deepEqual(news.bookings.map(b => [b.clientName, b.professionalName, b.serviceNames, b.status]), [['Anna Neri', 'Giulia Bianchi', 'Taglio donna', 'confirmed']]);
  assert.equal(news.messages.at(-1).clientName, 'Anna Neri');
  assert.match(news.messages.at(-1).body, /Prenotazione confermata/);
  assert.deepEqual(news.messages.filter(m => m.direction === 'in').map(m => m.body), ['vorrei un taglio martedì alle 15', 'Anna Neri', 'sì']);
  const quiet = await panel.call(`/api/live?after=${news.cursor}`);
  assert.deepEqual([quiet.messages, quiet.bookings, quiet.changed, quiet.cursor], [[], [], false, news.cursor]);
  assert.equal((await panel.call('/api/live?after=1;drop')).status, 400);
});
