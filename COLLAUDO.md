# synk 1.5.0 - protocollo di collaudo (non ancora eseguito su Windows reale)

I test automatici provano bot, agenda e dashboard contro PostgreSQL vero, con Google e WhatsApp
simulati. Non attestano il collaudo reale, che resta tutto da fare con questa lista.
**La firma di questa checklist richiede un PC di prova con i calendari e la sessione
WhatsApp del salone.** Non usare dati reali prima di completarla.

## Novità 1.5 (obbligatorio)
- [ ] Numeri: contare a mano gli appuntamenti di un mese finito in agenda e confrontare appuntamenti, disdetti e non venuti.
- [ ] Il mese in corso si ferma a oggi e il confronto dice «alla stessa data». «Quando siete pieni» torna con gli orari, le ferie e le chiusure vere.
- [ ] Da un telefono collegato la pagina Numeri non si vede e non si raggiunge.

## Novità 1.4 (obbligatorio)
- [ ] Doppio clic su INSTALLA_SYNK: si apre la guida nel browser, senza finestre nere che restano. Provare Edge e Chrome, e una cartella con spazi e accenti.
- [ ] Otto passi fino in fondo su un PC pulito, chiudendo la pagina a metà e riprendendo. File sbagliato, Docker spento, Internet staccato: la guida dice cosa fare.
- [ ] Icona sul desktop e accensione automatica: dopo un riavvio synk è acceso e non si vede nessuna finestra.
- [ ] "Apri ai telefoni": rispondere No al permesso di Windows non cambia nulla; con Sì l'ingresso si apre. Controllare le due regole "synk" nel firewall.
- [ ] Android e iPhone veri: QR del Wi-Fi, QR personale, codice scritto a mano. Un QR già usato o vecchio non entra.
- [ ] Ogni ruolo vede il suo: operatore solo la sua agenda e niente numeri interi; banco tutta. Segnare, spostare e disdire dal telefono arriva su Google e in dashboard.
- [ ] Avvisi su WhatsApp: verifica del numero, un avviso per ruolo, nessuno di notte, "Spegni gli avvisi" funziona.
- [ ] "Scollega", persona tolta, PC spento, cambio di indirizzo del PC, rete pubblica: il telefono e la guida spiegano cosa è successo.
- [ ] Da un telefono sul Wi-Fi: la dashboard (porta 8080) e il bot (porta 3000) non rispondono.
- [ ] Aggiornare una 1.3.0 con dati di prova alla 1.4.0: agenda intatta, telefoni chiusi, squadra già compilata.

## Novità 1.3 (obbligatorio)
- [ ] Accesso alla dashboard da Chrome ed Edge sul PC dell'attività.
- [ ] Prenotare da un telefono vero: "vorrei una piega sabato alle 10", nome, riepilogo, "sì". L'appuntamento compare in Agenda e nel calendario Google di chi lavora.
- [ ] Dallo stesso telefono: spostare, poi disdire. Google si aggiorna entro un minuto.
- [ ] Scrivere "vorrei parlare con una persona": in Messaggi compare "Chiede di te", il bot tace, i messaggi successivi si leggono.
- [ ] Spegnere il PC, mandare due messaggi, riaccendere: il bot risponde a quelli non letti e a nessuna chat più vecchia.
- [ ] Staccare WhatsApp dal telefono: dashboard e Google continuano, compare il codice da inquadrare senza riavviare nulla.
- [ ] Un impegno messo a mano su Google sparisce dagli orari proposti entro un minuto.
- [ ] Tenere aperta l'Agenda mentre un telefono vero prenota: l'isola mostra i messaggi e il foglietto arriva al suo posto entro pochi secondi.
- [ ] Accendere "chiedi a me": la prenotazione arriva gialla, "Va bene" e "Non posso" fanno partire il messaggio giusto.
- [ ] Spostare e disdire dalla dashboard con avviso: il cliente riceve il nuovo orario o la disdetta.
- [ ] Mettere un cliente in lista d'attesa, annullare un appuntamento compatibile, rispondere "sì" alla proposta.
- [ ] Promemoria del giorno prima e del giorno stesso: arrivano una volta sola e mai di notte.

## Dashboard e runtime (obbligatorio)
- [ ] Login/logout, scadenza sessione, token CSRF e accesso negato ai file interni.
- [ ] Servizi/operatrici/abilitazioni, ordine servizi e buffer per operatrice modificati dalla dashboard.
- [ ] Una risposta incerta/non disponibile non mostra un salvataggio riuscito; nessun fallback localStorage.
- [ ] Distinguere salvataggio DB, Calendar in coda e Calendar da verificare; niente modifiche su job pendenti.
- [ ] Verificare import whatsapp-web.js 1.34.7, evento ready piu stato CONNECTED, QR, LocalAuth persistente, riconnessione e shutdown con destroy senza logout.
- [ ] Verificare sandbox Chromium sul PC Docker/WSL2: nessun bypass implicito di sandbox o TLS.
- [ ] Esaminare npm audit e approvare/correggere le dipendenze prima di dati reali.

## Installazione e sicurezza
- [ ] Docker Desktop/WSL2 si avvia dopo login Windows; i container tornano attivi senza interventi.
- [ ] `localhost:8080` è accessibile solo dal PC dell'attività; login, logout e tentativi falliti sono testati.
- [ ] Licenza, credenziali Calendar e password restano in `secrets/`, `.env` e `runtime/`, fuori dal pacchetto.
- [ ] Verificare importazione iniziale di `setup/config.json` e modifiche da dashboard.

## Percorso guidato plug-and-play (obbligatorio sul PC destinatario)
- [ ] Estrarre tutto lo ZIP e usare una cartella locale fissa, non condivisa/cloud; provare percorsi con spazi e caratteri italiani.
- [ ] INSTALLA_SYNK.bat tecnico + Invio: team, servizi, orari e tre file privati senza modificare JSON o installare Node/PHP sul PC.
- [ ] Docker assente/spento/lento, contesto remoto e motore Windows producono un'indicazione utile, non un deploy su un host diverso.
- [ ] File/licenza/HWID errati bloccano prima di migrazioni/QR; nessun contenuto sensibile nei messaggi di errore.
- [ ] Annullare e riprendere: niente sovrascritture di credenziali o password PostgreSQL esistenti.
- [ ] Prima dell'import, correggere un file errato dal menu 9: conferma, backup privato, verifica e rollback byte-esatto se rifiutato. Provare file bloccato, annullamento e servizi attivi.
- [ ] Dopo import, opzioni 8/9 bloccate; modificare catalogo/orari in dashboard, non reimportare il template.
- [ ] Finestra password interattiva: mascherata, rivelazione/copia esplicite, nessuna stampa/rotazione; verificare appunti senza cancellare altri contenuti. Cronologia/cloud Windows da gestire separatamente.
- [ ] Primi passi mostra sei controlli aggiornati, errori non lasciano vecchi verdi e la manutenzione prevale; completamento non chiamato certificazione.
- [ ] Attivare l'accensione automatica, fare logout/login e riavvio reale: niente browser, nessuna password Windows salvata. Disattivare solo il link di questa cartella; non modificare Startup altrui.
- [ ] AVVIA_SYNK funzionano senza build/pull con immagini già presenti; immagini mancanti rimandano all'installazione.
- [ ] Seconda cartella sullo stesso progetto non sostituisce container della prima.
- [ ] Report assistenza locale: nessun upload, solo campi consentiti, niente chat/nomi/numeri, QR, credenziali/HWID o log. Runtime assente resta sconosciuto.
- [ ] Backup durante errore/interruzione non pubblicato come finale; vecchi dump integri conservati, SHA corrispondente, permessi privati e warning se assente/vecchio. Il recente non basta senza restore.

## Fusi orari e calendari (obbligatorio)
- [ ] In dashboard, salva un appuntamento alle 09:30 a gennaio (offset +01) e a luglio (offset +02): PostgreSQL e Google devono mostrare le stesse ore locali.
- [ ] Le ore 02:30 del 29 marzo 2026 (inesistente) e 25 ottobre 2026 (ambigua) devono essere respinte, non spostate automaticamente.
- [ ] Inserire in Google Calendar un evento **intera giornata**; verificare che blocchi anche gli slot nelle prime due ore del giorno.
- [ ] Verificare che l'outbox crei gli eventi nel `calendar_id` assegnato al job, non sempre nel calendario predefinito.
- [ ] Una prenotazione multipla WhatsApp e una proposta lista d'attesa devono essere rifiutate se il calendario generale è occupato anche quando quello di chi lavora è libero.
- [ ] Provare agenda “futuri/passati” nelle ore a cavallo della mezzanotte locale.

## Disponibilità e lista d'attesa (obbligatorio)
- [ ] Un evento Google solo nel calendario del salone blocca gli orari offerti dal percorso standard WhatsApp, anche quando l'operatrice è libera.
- [ ] Intervalli inferiori alla durata del servizio, adiacenti a eventi occupati, NON vengono proposti, neanche con MAX_OVERRUN abilitato.
- [ ] Un giorno di chiusura del salone a mezzanotte italiana non offre disponibilità del giorno precedente in UTC.
- [ ] Se Google Calendar risponde senza il campo eventi o con payload incompleto, il salvataggio è rifiutato.
- [ ] La modifica di stato di un appuntamento verso pending/confirmed verifica Google Calendar; un annullato non si riattiva senza nuova prenotazione.
- [ ] Le offerte della lista d'attesa scadono senza bloccare la richiesta fino a fine consenso; un invio incerto non duplica la stessa proposta.
- [ ] Le proposte della lista d'attesa con timestamp non validi o intervalli maggiori di 16 ore vengono scartate senza interrogare PostgreSQL.

## Prenotazioni / doppie prenotazioni
- [ ] Creare una nuova cliente senza appuntamenti precedenti, prenotare un servizio, verificare una sola scheda cliente e un solo evento Google.
- [ ] Indurre un errore Calendar e verificare che le vecchie viste non mostrino una prenotazione fittizia: endpoint legacy HTTP 410 e nessun nuovo dato locale.
- [ ] Confrontare le eventuali prenotazioni salvate nel browser dalla vecchia versione prima di abbandonare i dati legacy.
- [ ] Su almeno due calendari (operatrice + salone) inserire un evento esterno manuale; testare che la dashboard rifiuti uno slot in conflitto (HTTP 409).
- [ ] Togliere l'accesso Calendar o interrompere Internet; i salvataggi devono fallire (503) senza inserire un appuntamento confermato.
- [ ] Verificare Google Calendar creato, modificato, annullato e nessun doppione dopo riavvio durante l'outbox.
- [ ] Testare eventi ricorrenti, giornate intere, appuntamenti fuori orario, ferie, pause e cambio operatrice.
- [ ] Testare due salvataggi contemporanei per lo stesso slot: il vincolo PG blocca uno dei due.
- [ ] Testare servizio di 45' + buffer 15', modifica durata per singola operatrice, 2-6 servizi e ordine servizi.
- [ ] Verificare sincronizzazione *entrante* Google, conflitti e approvazione umana in Impostazioni, Da controllare.
- [ ] Verificare promemoria, ora legale/solare e idempotenza dopo riavvio.

## WhatsApp e AI
- [ ] Prima migrazione: vecchio bot OpenWA fermo, file vecchi intatti, nuova associazione QR e nessuna seconda istanza sullo stesso account.
- [ ] Riavvio sullo stesso host: profilo LocalAuth riutilizzato senza QR; revoca dal telefono e nuova associazione quando necessaria.
- [ ] Prima di ready, dopo disconnessione e durante arresto: /ready non indica operativita; QR non presente in log o file pubblici.
- [ ] Messaggi diretti e caption funzionano; gruppi, stati, broadcast e messaggi propri non attivano il bot.
- [ ] Se disponibile un mittente LID: risoluzione al numero corretto, stesso handoff/privacy/storico; nessun numero ricavato dalle cifre del LID.
- [ ] Invio incerto: nessun duplicato da retry automatico; dashboard segnala l'incertezza e non cancella il testo.
- [ ] QR in dashboard, riconnessione, scadenza sessione, avvio da PC acceso dopo spegnimento.
- [ ] Intervento umano: bot tace soltanto per la conversazione in carico, poi torna attivo.
- [ ] "Taglio e piega" insieme: un solo appuntamento, una sola persona, durata sommata.
- [ ] Provare risposte dopo ore, orario già occupato, nome errato, disconnessione provider e richiesta doppia concorrente.
- [ ] Ollama opzionale: modelli disponibili, classificatore separato, fallback se Ollama non risponde.

## Backup e ripristino
- [ ] Esportare un backup su USB BitLocker con checksum corrispondente; verificare la chiave di recupero separata.
- [ ] Testare RESTORE solo su un PC di prova con database popolato. Accertare flag di manutenzione scritto **prima** di pg_restore.
- [ ] Durante manutenzione niente prenotazioni, outbox, sync entrante, promemoria o follow-up automatici.
- [ ] Confrontare manualmente eventi Google e PostgreSQL (eventi orfani, mancanti, modifiche in conflitto); non riavviare operazioni stale.
- [ ] Verificare la riattivazione tecnica consapevole, con nuova sincronizzazione senza duplicati.
- [ ] Testare AGGIORNA_SYNK_TECNICO con ZIP piatto, rollback codice se healthcheck fallisce, retention runtime/secrets.

## Privacy e notifiche
- [ ] `privacy` mostra l'informativa specifica del salone; `cancella dati` elimina chat locale e crea una richiesta di revisione.
- [ ] Completare revisione esterna e chiudere la richiesta da Impostazioni, Da controllare; verificare la conservazione dati obbligatori.
- [ ] Verificare eliminazione chat oltre CHAT_RETENTION_DAYS e nessuna cancellazione automatica di prenotazioni.
- [ ] Provare notifiche locali e, solo con opt-in, email SMTP senza nominativi o numeri clienti.
- [ ] Accertare che PC spento significhi NESSUNA notifica esterna automatica (limite architetturale dichiarato).

## Verbale
PC/Windows: __________  Docker: __________  Data: __________
Calendari test: __________  WhatsApp di test: __________
Esito complessivo: [ ] PASSA  [ ] NON PASSA
Anomalie/azioni correttive: ______________________________________________
Tecnico responsabile: ___________________________________________________
