# Sicurezza e dati riservati

Il repository è pubblico e consultabile: qui stanno solo codice e dati inventati.
Non creare issue contenenti log con contatti clienti, numeri, messaggi, token,
QR o dati di prenotazione. **Per segnalare una falla scrivi in privato a
[oakvx7@gmail.com](mailto:oakvx7@gmail.com)**, non aprire un issue. Tratta la chiave privata di firma delle licenze e
le credenziali Google come materiale altamente sensibile.

I file `.env`, `secrets/`, dati PostgreSQL, `bookings.json`, sessioni browser,
licenze cliente e certificati privati **non devono essere committati**.
Lo script `npm run check:repo` intercetta alcune esposizioni accidentali, ma
non puo riconoscere tutte le credenziali o i dati personali.

Se un segreto finisce in un commit, eliminarlo dal commit **non basta**:
revoca subito la credenziale e valuta la bonifica dell'intera cronologia Git.
Non usare un archivio storico con credenziali attive come sorgente del repo.

Dashboard, API del bot e database rispondono **solo su questo computer**: non
aprirne le porte alla rete o a Internet e non usare Docker remoto. L'unica
eccezione è l'ingresso dei telefoni, facoltativo e spento di serie. Un accesso da
fuori richiede un progetto di sicurezza distinto (HTTPS, reverse proxy e
autenticazione), non una modifica alle porte. Conservare backup cifrati separati.

## Ingresso dei telefoni (facoltativo)

- È un sito separato, su una porta sua: serve solo la pagina del telefono. Da lì
  non si raggiungono dashboard, messaggi, impostazioni, bot o database.
- Si apre dalla guida, con il permesso di Windows. Il firewall lo lascia passare
  solo dalla rete locale su reti private e lo blocca su quelle pubbliche.
- Gli inviti valgono 10 minuti e una volta; le chiavi dei telefoni 30 giorni
  dall'ultimo uso. Nel database ci sono solo le impronte.
- **Il collegamento è http, non cifrato.** Chi è sullo stesso Wi-Fi può, con gli
  strumenti giusti, leggere il traffico o copiare la chiave di un telefono. Usare
  il Wi-Fi dell'attività con una buona password, mai quello dei clienti.
- Non aprire questa porta sul router. Le richieste con un indirizzo pubblico sono
  rifiutate, ma non è una protezione su cui contare.
- Telefono perso o persona che se ne va: «Scollega» in Attività, Squadra.

Rischi valutati uno per uno: [docs/SQUADRA.md](docs/SQUADRA.md).

## Strumenti guidati e assistenza locale

- La guida nel browser ascolta solo su `127.0.0.1`, con una chiave nuova a ogni
  apertura, e si chiude da sola. Non restituisce licenza, credenziali o token; la
  password della dashboard si vede solo premendo «Fammela vedere». Gli appunti in
  `runtime/setup-state/` non contengono password.
- Import ordinario create-only; correzione esplicita solo prima del primo import,
  a servizi fermi, con mutex, backup e rollback se il file non supera il doctor.
  `runtime/private-file-backups/` può contenere vecchie credenziali e copie
  rifiutate: è privato come `secrets/`, non va allegato a issue o report.
- Nella console per tecnici la finestra password è mascherata e non stampa il valore. Mostra/copia solo su
  clic; lo svuotamento condizionale degli appunti non elimina cronologia/cloud
  Windows. Preferire un gestore password; evitare cartelle sincronizzate.
- Il report assistenza in `runtime/support/` usa una allowlist di metadati/stati,
  non filtri su log arbitrari. Esclude chat, nomi/contatti, QR, token, HWID,
  payload licenza e credenziali. Nessun upload automatico: rileggere prima di
  condividere anche un report minimizzato. Non è una scansione forense completa.
- Il token admin viene usato solo dal worker interno al container bot esistente,
  con richiesta loopback, timeout, limite corpo e redirect vietati. Non viene
  inviato automaticamente alla porta host, che potrebbe appartenere ad altri.
- Autostart per utente dopo login, si sceglie nella guida: non servizio/admin. Non memorizza la
  password Windows e non sostituisce collegamenti modificati o di altre cartelle.
- Il doctor offline non avvia DB, browser o provider e non attesta la condivisione
  Google. La checklist dashboard conserva `productionReady: false`: anche un
  backup recente è soltanto un'indicazione di metadati, non una prova di restore.
- I backup PostgreSQL sono staging + controllo strutturale + SHA256 prima della
  pubblicazione finale. Restano personali e non cifrati in automatico; provare
  periodicamente restore e copia esterna cifrata. Un checksum non autentica la fonte.

## Integrità e responsabilità della distribuzione

synk distribuito con sorgente modificabile non offre DRM inviolabile: chi modifica il codice può aggirare controlli locali. Custodire fuori dal repository la chiave di firma, distribuire immagini versionate e formalizzare il diritto d'uso con la licenza sottoscritta. Il controllo del rollback dell'orologio è limitato all'esecuzione corrente e non garantisce revoca remota; i file clienti, le sessioni e i backup richiedono protezione e conservazione locale concordate.

## Licenza d’uso e attivazione

synk è a pagamento per tutti e richiede una licenza sottoscritta con il titolare
([LICENSE.md](LICENSE.md)). Il file di attivazione firmato e legato all’HWID è
rilasciato a mano; non esiste una modalità che salti il controllo. La chiave
privata di firma resta separata dai sorgenti e dalle installazioni.

## Dipendenze e sessione WhatsApp

Audit del 30 dicembre 2026: 16 rilievi noti (8 elevati, 8 moderati, zero critici),
in gran parte ereditati da whatsapp-web.js 1.34.7 e Puppeteer. La correzione proposta da npm è un
ritorno a whatsapp-web.js 1.17.1, che romperebbe l’integrazione. Vanno valutati
prima dell’uso con dati veri. Un rilievo critico blocca la pubblicazione.

LocalAuth e cache web sono nella directory privata `runtime/session/whatsapp-web.js/`
nel deploy Compose, non nei sorgenti. Il normale arresto usa destroy, non logout.
La prima migrazione richiede un nuovo QR; i vecchi file OpenWA restano intatti.
Non eseguire due bot sullo stesso account. Il QR PNG e la stringa nativa non
vengono salvati o loggati dall’adapter; l’endpoint autenticato rifiuta anche
un timestamp nel futuro. Gli invii dall’esito incerto non sono ritentati in
automatico e non vengono registrati come consegne confermate.

Gli avvisi e i testi originali dei nuovi componenti sono in
[deploy/THIRD_PARTY_NOTICES.md](deploy/THIRD_PARTY_NOTICES.md). Questo non sostituisce
l’inventario/revisione delle altre dipendenze, dei pacchetti Docker o dei termini
WhatsApp.
