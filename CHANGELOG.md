# Changelog

## 1.5.0 (30 dicembre 2026)

### Numeri
- **La pagina dei numeri è tornata.** Era uscita dalla dashboard con la 1.3.0-rc.1, e in quelle note non c'era scritto.
- Appuntamenti, disdetti, non venuti, clienti nuovi e già venuti. Il mese in corso si confronta con quello prima **alla stessa data**.
- Mese per mese fino a un anno, servizi più richiesti, e quanto siete pieni ora per ora: dice qual è il momento da riempire. Ferie, pause e chiusure non contano come ore vuote.
- Stima a listino: è la somma dei prezzi dei servizi fatti, non l'incasso.
- Solo totali, contati sul computer: niente nomi di clienti e niente confronti fra chi lavora. Dai telefoni non si raggiunge.

## 1.4.0 (30 dicembre 2026)

### Squadra e telefoni
- **Ognuno la sua agenda sul telefono.** Si inquadra un codice, si entra dal Wi-Fi dell'attività e si vedono i propri appuntamenti: segnare, spostare, disdire, chiudere un lavoro. Si aggiorna da sola.
- **Ruoli**: operatore vede la sua agenda, banco quella di tutti, titolare anche i problemi tecnici. Si danno in Attività, Squadra, insieme ai telefoni collegati e a «Scollega».
- **Avvisi su WhatsApp per ruolo**, dopo aver verificato il numero. Mai di notte, e più modifiche di fila diventano un messaggio solo.
- **Chi ha fatto cosa**: ogni modifica all'agenda dice chi l'ha fatta e da dove.
- L'ingresso dei telefoni è facoltativo, spento di serie e separato: da lì dashboard, messaggi e impostazioni non si raggiungono. Il collegamento non è cifrato, va usato il Wi-Fi dell'attività. Dettagli in `docs/SQUADRA.md`.

### Installazione
- **Guida nel browser**: otto passi al posto della console, file da trascinare, ripresa da dove si era. I controlli che falliscono riportano al passo da sistemare.
- **synk lavora in sottofondo**, senza finestre aperte. Icona sul desktop e accensione automatica si scelgono nella guida.
- Dalla stessa guida: accendi, spegni, controlla, rivedi la password, apri ai telefoni.
- La console resta per i tecnici con `INSTALLA_SYNK.bat tecnico`.

### Dashboard
- La prima volta una pagina accompagna: WhatsApp, calendari controllati uno per uno, «Lavorate in più di uno?».

### Correzioni
- Docker presente due volte nel percorso di Windows non viene più scambiato per Docker mancante.

## 1.3.0 (30 dicembre 2026)

Prima versione. Contiene tutto quello che era in 1.3.0-rc.1.

### Licenza
- **synk è a pagamento per tutti**, anche per uso privato: serve una licenza sottoscritta con il titolare. Cade l'uso privato gratuito previsto dai termini dell'8 novembre 2026, che resta valido per le copie già distribuite con quei termini.

### Pubblicazione
- Le release si pubblicano solo a mano, con tag `vX.Y.Z`. Tolte la prerelease a ogni commit e la release settimanale.
- Pacchetto e updater Windows accettano anche versioni stabili, non più solo `-rc.N`.

### Pulizia
- Tolti moduli mai usati, il vecchio strato JSONB delle prenotazioni con la sua migrazione, i report delle RC e i documenti superati.

## 1.3.0-rc.1 (29 dicembre 2026)

### Dashboard e marchio
- Interfaccia nuova: un'isola in alto fa da menu, mostra i messaggi mentre arrivano e annuncia le prenotazioni; il foglietto vola al suo posto in agenda. A sinistra lo spillone dei lavori finiti.
- Agenda del giorno con una colonna per persona, settimana, clienti, lista d'attesa, servizi, squadra, orari, ferie, impostazioni. Versione scura e telefono.
- Marchio rifatto da zero: lo spillone da banco dei foglietti. Tutto si rigenera con `node docs/brand/build.mjs --images`.
- synk non è più solo per i saloni: testi del bot, della dashboard e dell'installazione valgono per qualunque attività su appuntamento.

### Novità
- **Approvazione**: facoltativa, da Impostazioni. La prenotazione da WhatsApp tiene il posto e aspetta un sì in dashboard; il cliente riceve l'esito.
- **Avvisi al cliente** quando dalla dashboard si accetta, rifiuta, sposta o disdice un appuntamento.
- **Novità in tempo reale** (`/api/live`): messaggi e prenotazioni compaiono entro pochi secondi, senza ricaricare.
- Un lavoro si può segnare come fatto, o come «non è venuto», appena è cominciato.
- Lista d'attesa visibile in dashboard; rispondere «sì» a un posto liberato lo prenota davvero.
- Messaggi arrivati a computer spento: ripresi alla riaccensione, fino a 48 ore, solo non letti.
- Feste nazionali già chiuse, giorni liberi settimanali, sinonimi dei servizi modificabili.

### Corretto
- **Perdita di dati**: ogni modifica del bot riscriveva tutti gli appuntamenti da una copia vecchia. Ora tocca solo il suo.
- **Accesso impossibile da un browser vero**: `Referrer-Policy: no-referrer` faceva arrivare `Origin: null`, rifiutato con 403.
- **Il bot non ripartiva** se una chat salvata non aveva il telefono.
- WhatsApp scollegato fermava anche dashboard e Google Calendar. Ora si ricollega da solo e il resto continua.
- I messaggi non gestiti dal bot, o arrivati a bot in pausa, non si potevano leggere.
- La conversazione si perdeva dopo 15 minuti. Ora dura 12 ore, e l'orario si ricontrolla prima di prenotare.
- «Venerdì» veniva letto come l'operatrice Verdi; una cliente con lo stesso nome di chi lavora era scambiata per lei; le parole con l'accento finale non erano riconosciute.
- «Avete posto oggi?» perdeva il giorno dopo mezzogiorno; cambiare ora dava un falso «già occupato»; durate personali, pause, ferie e calendario principale erano ignorati in alcuni percorsi.

### Dipendenze
- Nessun rilievo critico (prima uno). Restano 8 elevati e 8 moderati, da valutare prima dell'uso con dati veri. Tolto `rrule`.

### Da sapere aggiornando
- Lo stato `attesa` diventa `pending`, automaticamente.
- `MULTI_BOOKING_WHATSAPP_ENABLED` ora vale 1 se non è impostato. Le installazioni esistenti tengono il valore del loro `.env`.

## Prima della 1.3.0

### Automazione delle GitHub Releases (9 novembre 2026)
- Il workflow Prerelease pubblica una prerelease verificata per ogni commit di `master`, con tag legato allo SHA completo.
- Ogni lunedi alle 06:17 UTC crea una GitHub Release settimanale pubblica con tag ISO-week univoco, anche senza modifiche.
- Le release settimanali restano **RC di collaudo**, non sono etichettate Latest e non indicano conformita o prontezza produzione.
- CI completa, SHA256 e manifest verificato sul commit esatto; i tag non vengono mai spostati e i rerun non sostituiscono asset precedenti.
- Modalita manuali: solo artifact, prerelease per commit, weekly Release e bozza RC.


### Percorso guidato Windows e checklist (8 novembre 2026)
- Wizard senza JSON manuali: catalogo/orari iniziali validati prima del DB, nome
  salone inizializzato una volta, import file privati e ambiente riprendibile.
- Preflight Docker locale/Linux/Compose, doctor read-only senza rete/dependencies
  con verificatore di produzione, attesa servizi e blocco progetti di altre root.
- Menu nel launcher esistente: avvio senza build/pull, diagnostica, finestra
  password mascherata, autostart per utente opt-in e report status-only locale.
- Esteso il guard Docker locale/ownership anche agli entrypoint tecnici storici,
  prima delle operazioni di aggiornamento, restore, export, riconciliazione e AI.
- Recupero configurazione e correzione file privati soltanto prima del primo
  import, con conferme e backup; rollback del file rifiutato dal doctor.
- Checklist dashboard autenticata: DB, firma/attivazione, catalogo, WhatsApp,
  sync Calendar e backup; progress/azioni sicure, nessun vecchio verde su errore
  e nessuna certificazione produzione implicita.
- Backup atomici finali con staging, pg_restore --list e SHA256. Conservati i
  precedenti in caso di errore; metadata recenti non attestano un restore.
- 239 test Node, casi backup con fault injection, regressioni Windows 5.1/7,
  integrazioni PG/PHP e test Docker doctor effettivo. CI aggiunge restore reale
  di un DB PostgreSQL 16 sintetico: nessuna prova sul PC destinatario implicita.
- Guide, checklist di collaudo e anteprime aggiornate con sole fixture sintetiche.
  Nessuna nuova PR/tag/release o pubblicazione npm, nessun bypass attivazione,
  allargamento porte, sandbox disattivata o cambio ai diritti d'uso.

### Migrazione e decisione di licenza precedenti

- Definito il modello proprietario/source-available: uso privato non commerciale
  gratuito per persone fisiche; ogni altro uso su accordo commerciale scritto,
  senza fissare prezzi o royalties e senza affermare conseguenze penali automatiche.
- Allineati metadati, README, asset e istruzioni alla licenza personalizzata.
  Firma/HWID restano richiesti anche per l’attivazione privata gratuita, con
  emissione manuale; nessun bypass o sistema automatico di incasso introdotto.
- Migrato il runtime da OpenWA a whatsapp-web.js 1.34.7 (Apache-2.0), con
  LocalAuth isolato e QR PNG soltanto in RAM tramite qrcode 1.5.4 (MIT).
  Rimossi OpenWA e l’override parse-url dal lockfile; vecchie sessioni intatte,
  nuova associazione richiesta e arresto senza logout.
- Introdotto adapter per ready/stato, invio singolo, esito incerto senza retry,
  normalizzazione di messaggi e LID, coda limitata e chiusura anche di un browser
  avviato in ritardo. Conservati dispatcher/inbox e verifica firma/HWID.
- Estesa la suite a 139 test Node; contratto nuovo SDK nel job Docker e verifica
  documentazione offline in CI. Aggiornate guide, asset e avvisi di terzi.
- Audit produzione migrato: 19 rilievi (8 moderati, 11 elevati, zero critici),
  contro 57 precedenti; SBOM locale di 335 componenti. Nessun via libera produzione
  o collaudo WhatsApp reale implicito, nessuna release pubblicata.

## 1.2.0-rc.6 — ricostruzione per collaudo

- Riscritti i componenti mancanti `dashboard/`, `deploy/`, `assets/`, `strumenti/`
  e aggiunto un esempio di configurazione iniziale senza dati reali.
- Dashboard autenticata, sessioni limitate, CSRF, verifica Ed25519 della licenza,
  proxy interno con allowlist e accesso web limitato agli entrypoint autorizzati.
- Editor normalizzato PostgreSQL: clienti indipendenti dallo storico, servizi
  ordinati, durate per operatrice e buffer; verifica Calendar fail-closed,
  transazione/outbox, controllo concorrenza e sospensione durante riconciliazione.
- Centro operativo, chat/presa in carico/QR, note cliente, catalogo, orari,
  assenze, consenso lista d’attesa, impostazioni e download backup.
- Ricostruiti installazione, aggiornamento ZIP piatto con checksum/manifest,
  backup binario, ripristino sospeso e export USB verificato BitLocker.
- Aggiunti lockfile npm, protezioni Git, build con `npm ci`, controlli di pacchetto,
  test UI/archivio/PHP/Windows/database e workflow CI/prerelease manuale.
- **Compatibilità OpenWA:** la versione 5.1.0 dichiarata nel pacchetto precedente
  non esporta `create`/`ev` usati dal bot. Dipendenza allineata alla 4.76.0 esatta,
  con test del contratto di import, stato `CONNECTED` e chiusura browser v4.
  Argomenti Chromium espliciti senza bypass impliciti TLS/sandbox, QR nei log
  disattivato. Non è stata effettuata una migrazione API v5.
  Nodemailer aggiornato alla 10.4.0 e parser URL transitivo fissato alla 8.1.0
  per rimuovere gli avvisi critici del parser, con test di compatibilita.
  Rimangono dipendenze legacy e avvisi elevati.

### Non certificato

Nessun collaudo reale di Docker Desktop/WSL2, account WhatsApp, Google Calendar,
SMTP, USB BitLocker e recovery completo sul PC del salone. L’interfaccia
ricostruita non garantisce parità grafica/funzionale con i file persi. La
pubblicazione stabile rimane fuori da questa procedura.
