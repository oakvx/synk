# synk: primi passi guidati su Windows

**Prima di usarlo con clienti veri completa il collaudo.** Non devi installare Node.js o PHP sul PC: sono nelle immagini Docker. Servono Windows con Docker Desktop/WSL2 e motore Linux, Internet per la preparazione e per Google/WhatsApp, più i file di attivazione e del service account. Non vengono creati nuovi account cloud obbligatori.

## 1. Prepara una cartella fissa

Estrai **tutto** lo ZIP in una cartella locale dedicata: devi vedere insieme `compose.yaml`, `INSTALLA_SYNK.bat` e `strumenti/`. Non eseguire i BAT dall'interno dello ZIP. Evita cartelle condivise, pubbliche o sincronizzate con OneDrive/Dropbox: contengono anche segreti e dati personali. Non è implementato un rilevatore universale delle cartelle cloud.

Non spostare la cartella dopo l'installazione. Un'altra cartella che tenta di usare lo stesso progetto Docker viene bloccata, non sostituisce silenziosamente i container esistenti.

## 2. Tieni a portata di mano

- `license.txt` firmato e `license-public.pem` del titolare, più l'**HWID** associato alla tua attivazione. Non importare la chiave privata di firma.
- `google-service-account.json` originale, scaricato dalla console Google.
- ID del calendario principale ed email dei calendari di chi lavora con te. Condividi tutti i calendari operativi con il service account, con autorizzazione a gestire gli eventi.
- Team, servizi, prezzi facoltativi e orari iniziali.

synk è a pagamento per tutti, anche per uso privato: prima di installarlo serve una licenza sottoscritta con il titolare. Il file di attivazione firmato e legato all'HWID viene rilasciato a mano a chi ha la licenza; il wizard non ne crea. Contatto: oakvx7@gmail.com.

## 3. Installa con la guida

Doppio clic su **`INSTALLA_SYNK.bat`**: si apre una pagina nel browser, senza finestre nere. Sono otto passi, e quello che scrivi resta anche se chiudi.

1. **Docker**: guarda se c'è, lo accende, oppure ti dice dove scaricarlo.
2. **La tua attività**: nome, se lavori da solo o in squadra, le persone con il loro indirizzo Google.
3. **Servizi**: nome, minuti, prezzo facoltativo e chi li fa.
4. **Orari**: giorni, apertura, chiusura e pausa.
5. **Google Calendar**: trascini il file del service account e copi l'indirizzo con cui condividere i calendari.
6. **Licenza**: trascini i due file, anche insieme, e scrivi il codice di installazione (HWID).
7. **Password**: la scegli tu. Qui decidi anche se accendere synk con il computer e se metterlo sul desktop.
8. **Accendi**: scarica, prepara, controlla e apre la dashboard.

La prima volta ci vogliono diversi minuti. La pagina si può chiudere, il lavoro continua in sottofondo. Se il controllo trova qualcosa che non va, «Sistema» ti riporta al passo giusto. I file sbagliati si cambiano trascinando quelli giusti: i vecchi restano in `runtime/private-file-backups/`, che è privata come `secrets/`.

Dopo la prima accensione persone, servizi e orari si cambiano dalla dashboard. Riaprendo `INSTALLA_SYNK.bat` trovi i comandi del computer: accendi, spegni, telefoni, controllo, password.

La guida risponde solo a questo computer e si chiude da sola dopo dieci minuti che non la usi. synk resta acceso.

## 4. Completa la pagina iniziale nella dashboard

Accedi a `http://127.0.0.1:8080/`. La prima volta trovi una pagina che ti accompagna: WhatsApp con il codice da inquadrare, i calendari controllati uno per uno, la squadra. In Impostazioni, Primi passi, restano i sei controlli: **database, attivazione, catalogo, WhatsApp, Calendar e backup**.

- Passando da OpenWA serve un nuovo QR; lascia intatti i vecchi file e non avviare due bot sullo stesso account.
- Verifica Calendar con calendari di prova: creazione, spostamento, annullamento, eventi esterni e indisponibilità di rete.
- Segui gli avvisi sui backup. “Recente” riguarda solo i metadati di un dump finale compatibile: non attesta checksum, restore o copia esterna cifrata.
- Anche sei controlli completati **non certificano produzione o collaudo**. Firma `COLLAUDO.md` solo dopo prove reali sul PC di prova.

### I telefoni di chi lavora con te

1. Riapri `INSTALLA_SYNK.bat` e premi **«Apri ai telefoni»**. Windows chiede il permesso: rispondi Sì. Se non vedi la finestra, guarda nella barra in basso.
2. Nella dashboard, in Attività, Squadra, scegli il ruolo di ogni persona e premi **«Collega»**. Il primo codice porta il telefono sul Wi-Fi, il secondo lo collega alla sua agenda. Vale 10 minuti e una volta sola.
3. Dal telefono, chi vuole attiva gli avvisi su WhatsApp: scrive il suo numero e il codice che riceve.

Funziona sul Wi-Fi dell'attività e con il computer acceso. **Il collegamento non è cifrato**: usa un Wi-Fi con password, non quello dei clienti, e non aprire la porta sul router. Se i telefoni smettono di entrare premi **«Ricontrolla la rete»**; spesso il router ha cambiato indirizzo al computer, e conviene fargli riservare sempre lo stesso.

## 5. Console per tecnici

La console di sempre resta. Apri la cartella di synk, scrivi `INSTALLA_SYNK.bat tecnico` nella barra dell'indirizzo e premi Invio. Usa le stesse funzioni della guida.

| Numero | Operazione |
| --- | --- |
| 1 | Installa o riprende il setup; non sovrascrive automaticamente i file privati presenti. |
| 2 | Avvia e apre la dashboard; equivalente al percorso quotidiano. |
| 3 | Diagnostica offline, senza stampare credenziali, avviare DB o contattare i provider. Richiede Docker e immagini già preparate. |
| 4 | Riapre la finestra password locale, senza cambiarla. |
| 5 | Crea un report assistenza **solo locale** in `runtime/support/`. |
| 6 | Propone e richiede conferma `ATTIVA` per l'avvio automatico dopo il login Windows. |
| 7 | Disattiva solo il collegamento di avvio automatico gestito per questa cartella. |
| 8 | Rifà il file iniziale con conferma e backup, **solo prima del primo import**. |
| 9 | Corregge uno dei tre file privati iniziali, **solo prima del primo import**, a servizi fermi. |
| 0 | Esce senza avviare nulla. |

### Hai importato un file sbagliato?

Se il primo setup si ferma nel preflight, scegli **9**, seleziona il file e conferma `SOSTITUISCI`. Serve la diagnostica già disponibile nell'immagine. Il file precedente viene conservato in `runtime/private-file-backups/`; il nuovo file è sottoposto al controllo pertinente del doctor. Se non supera il controllo, viene ripristinato l'originale. Anche le copie rifiutate restano private: non allegarle all'assistenza.

È un recupero del **primo setup**, non un sistema di rinnovo o rotazione in produzione. Una chiave pubblica formalmente valida non prova da sola che la licenza sia firmata da quella chiave: il controllo separato di firma deve comunque riuscire. Correggi gli altri punti segnalati e rilancia **1**; nessun servizio parte da questa riparazione. Per rinnovi o rotazioni dopo l'import contatta il tecnico.

### Accensione automatica

Si sceglie nella guida, o dalla console con l'opzione **6**. Crea un collegamento nella cartella Esecuzione automatica dell'utente, non un servizio o un'attività amministrativa. Non richiede o salva la password Windows. Funziona **dopo il login**, non a PC spento; anche Docker Desktop deve poter partire. Non apre il browser automaticamente. Prima di spostare la cartella disattivalo dalla vecchia copia; non vengono rimossi collegamenti di altre installazioni.

### Assistenza senza inviare l'intera installazione

L'opzione **5** seleziona versione, piattaforma e stati tecnici conosciuti. Non copia log grezzi, chat, contatti, QR, token, HWID o contenuto delle licenze/credenziali. La lettura del runtime avviene autenticata **dentro il container bot esistente**, non inviando il token a un servizio sconosciuto sulla porta host.

Il report **non viene caricato o inviato automaticamente**. Rileggilo e condividi solo quel JSON con il tecnico. Non inviare `.env`, `secrets/`, sessioni, dump, backup dei file privati o screenshot del QR. Se il runtime non è disponibile, i relativi stati possono restare sconosciuti: non sono una diagnosi di causa certa.

## 6. Ogni giorno e manutenzione

- Apri synk dall'icona sul desktop o con `AVVIA_SYNK.bat`: se è spento lo accende, senza scaricare niente.
- Non aprire porte a mano e non usare un Docker remoto. Dashboard e API restano sul PC; l'unico ingresso dalla rete locale è quello dei telefoni.
- I backup automatici sono dump PostgreSQL locali, circa ogni 24 ore con retention 14 giorni. Staging, verifica strutturale e SHA256 evitano di pubblicare come finale una copia interrotta; non sostituiscono restore e copia esterna cifrata. Non comprendono segreti o profili WhatsApp.
- Per export, aggiornamento e restore usa gli entrypoint tecnici descritti in `LEGGIMI.txt` e `RELEASE.md`. Dopo un restore non rimuovere il blocco Calendar e non ripetere automaticamente vecchi job.
- L’avviso “agenda sospesa” prevale sui normali avvii: serve riconciliazione tecnica, non un altro clic su Installa.

**Limiti ancora aperti:** collaudo Windows/Docker Desktop/WSL2 e sandbox Chromium sul PC destinatario, prova della guida e dei telefoni su una rete vera, Google/WhatsApp reali, SMTP se richiesto, restore/recovery e USB BitLocker. Restano anche i rilievi delle dipendenze da valutare. La guida riduce i passaggi manuali, non li trasforma in una certificazione di idoneità.
