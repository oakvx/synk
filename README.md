<p align="center"><img src="docs/assets/copertina.png" width="100%" alt="synk. Ti scrivono su WhatsApp, synk se l'è già segnato."></p>

# synk

**«L'altro giorno m'ha scritto la Gianfranca e non me lo son mica scritto.»**

Chi lavora su appuntamento riceve le richieste su WhatsApp e le segna su foglietti. synk risponde al cliente, trova un orario davvero libero, lo mette in agenda e su Google Calendar. Va bene per un'officina, un barbiere, uno studio, chi dà ripetizioni: servizi, persone e orari li decidi tu. Gira su un computer dell'attività, i dati restano lì.

<img alt="Release" src="https://img.shields.io/badge/release-1.5.0-ee4b2b?style=flat-square&labelColor=000">
<img alt="Node.js 22/24" src="https://img.shields.io/badge/Node.js-22%20%2F%2024-0b5c4b?style=flat-square&labelColor=000">
<img alt="PHP 8.3" src="https://img.shields.io/badge/PHP-8.3-0b5c4b?style=flat-square&labelColor=000">
<img alt="PostgreSQL 16" src="https://img.shields.io/badge/PostgreSQL-16-0b5c4b?style=flat-square&labelColor=000">
<a href="https://github.com/oakvx/synk/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/oakvx/synk/actions/workflows/ci.yml/badge.svg?branch=master"></a>
<a href="https://github.com/oakvx/synk/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/oakvx/synk?style=flat-square&color=ffc83d&labelColor=000"></a>
<a href="LICENSE.md"><img alt="Licenza a pagamento" src="https://img.shields.io/badge/licenza-a%20pagamento-555?style=flat-square&labelColor=000"></a>

> [!WARNING]
> **synk è a pagamento per tutti**, anche per uso privato: prima di installarlo serve una [licenza](LICENSE.md) sottoscritta con me. [Scrivimi](mailto:oakvx7@gmail.com).
>
> Prima di usarlo con clienti veri completa la [checklist di collaudo](COLLAUDO.md) e valuta i rilievi di sicurezza aperti: il collegamento WhatsApp non è stato convalidato su una sessione reale.

## Come funziona

<p align="center"><a href="docs/assets/agenda.webp"><img src="docs/assets/agenda.webp" width="100%" alt="Agenda del giorno: una colonna per persona, l'isola in alto mostra il messaggio appena arrivato e a sinistra lo spillone dei lavori finiti."></a></p>

- **L'isola in alto** è il menu. Quando qualcuno scrive si allarga, mostra la conversazione e poi il foglietto vola al suo posto in agenda.
- **I foglietti:** bianco è confermato, giallo aspetta un tuo sì, rosso è appena arrivato.
- **Lo spillone** si riempie con i lavori finiti.
- **Il bot** capisce «sabato mattina», «alle 4», «taglio e piega», «devo spostare», «avete posto oggi?». Se chiedono di una persona si ferma e ti avvisa.
- **Ognuno ha la sua agenda sul telefono.** Inquadra un codice, entra dal Wi‑Fi dell'attività e vede i suoi appuntamenti. Gli avvisi su WhatsApp seguono il ruolo.
- **I numeri del mese:** come va rispetto a quello prima, i servizi più richiesti e i momenti da riempire.
- **Decidi tu:** puoi far passare da te ogni prenotazione, e quando sposti o disdici synk può avvisare il cliente.

| Conversazioni | Versione scura |
| --- | --- |
| <img src="docs/assets/messaggi.webp" alt="Pagina dei messaggi con una prenotazione completa"> | <img src="docs/assets/agenda-scura.webp" alt="Agenda con i colori scuri"> |

<p align="center"><img src="docs/assets/numeri.webp" width="100%" alt="Pagina Numeri: appuntamenti, disdetti, non venuti e clienti del mese, andamento mese per mese e servizi più richiesti."></p>

Le schermate sono la dashboard vera con fixture sintetiche: non certificano un collegamento WhatsApp o Google Calendar funzionante. Marchio e immagini: [docs/brand](docs/brand/README.md).

## Quick start

Per chi ha la licenza. Su Windows, la prima volta con un WhatsApp e un calendario **di prova**.

**Prima di partire ti servono:**

- [Docker Desktop](https://www.docker.com/products/docker-desktop/), con WSL2
- `license.txt` e `license-public.pem`, che ricevi da me con la licenza, più l'HWID associato
- `google-service-account.json`, con il calendario di prova condiviso con quell'account e l'ID del calendario

**Poi:**

1. Scarica lo ZIP `synk-…` da [Releases](https://github.com/oakvx/synk/releases) ed estrailo **tutto** in una cartella fissa, fuori da OneDrive.
2. Doppio clic su `INSTALLA_SYNK.bat`: la guida si apre nel browser e ti accompagna in otto passi. I tre file li trascini nella pagina.
3. Alla fine si apre <http://127.0.0.1:8080/>: entra con la password che hai scelto e collega WhatsApp con il QR.
4. Siete in più di uno? Riapri la guida, premi **Apri ai telefoni**, poi **Collega** accanto a ogni persona.
5. Da un altro telefono scrivi «avete posto domani mattina?» e guarda il foglietto arrivare in agenda.

synk lavora in sottofondo, senza finestre aperte. Dal giorno dopo basta l'icona sul desktop, o `AVVIA_SYNK.bat`. Se qualcosa non va, riapri `INSTALLA_SYNK.bat` e premi **Controlla che sia tutto a posto**.

Guida completa: [Primi passi](deploy/PRIMI_PASSI.md).

## Indice

- [Come funziona](#come-funziona)
- [Quick start](#quick-start)
- [Panoramica](#panoramica)
- [Architettura](#architettura)
- [Servizi (Docker Compose)](#servizi-docker-compose)
- [Modello dati e invarianti](#modello-dati-e-invarianti)
- [Consistenza con Google Calendar](#consistenza-con-google-calendar)
- [Messaggistica WhatsApp](#messaggistica-whatsapp)
- [Squadra e telefoni](#squadra-e-telefoni)
- [Numeri](#numeri)
- [Scheduler e worker](#scheduler-e-worker)
- [Configurazione](#configurazione)
- [Privacy e sicurezza](#privacy-e-sicurezza)
- [Sviluppo e test](#sviluppo-e-test)
- [Installazione su Windows](#installazione-su-windows)
- [Stato della release](#stato-della-release)
- [Licenza](#licenza)
- [Documentazione](#documentazione)

## Panoramica

synk gestisce agenda, anagrafiche, servizi, squadra e conversazioni WhatsApp. L'installazione è **locale** (un PC con Docker Desktop / WSL2): i dati applicativi risiedono in un PostgreSQL locale. Google Calendar e WhatsApp restano provider esterni. **Locale non significa offline.**

Principi di progetto:

- Uno slot non è mai presunto libero se Calendar non risponde in modo affidabile.
- La scrittura transazionale su PostgreSQL è separata dall'effetto asincrono su Google Calendar. Un'operazione **in coda** non è una conferma di sincronizzazione.
- Ogni stato incerto è visibile in dashboard (`pending`, `attention`, `needs_attention`) e delegabile a una persona.
- WhatsApp scollegato non ferma l'agenda: dashboard e Google Calendar continuano, la riconnessione è automatica.
- L'AI locale (Ollama) è opzionale, disattivata di default, e non riceve le note cliente.

## Architettura

<p align="center"><a href="docs/assets/schema.png"><img src="docs/assets/schema.png" width="100%" alt="Schema: il cliente scrive su WhatsApp, il bot Node.js risponde e scrive su PostgreSQL e Google Calendar. Dashboard PHP, database, copie giornaliere e AI facoltativa stanno sul computer dell'attività."></a></p>

Le porte dei servizi rispondono solo su `127.0.0.1`. L'unica che si può aprire sulla rete locale è quella dei telefoni, spenta di serie.

| Livello | Tecnologia |
| --- | --- |
| Dashboard amministrativa | PHP 8.3; sessioni, CSRF, proxy server-side verso l'API interna del bot |
| Backend | Node.js 22/24 (ESM), Express 4; automazioni, API amministrativa, scheduler |
| Persistenza | PostgreSQL 16; vincoli, transazioni, outbox, saga |
| Agenda | Google Calendar API (`googleapis`), service account, sync token incrementale |
| Messaggistica | `whatsapp-web.js@1.34.7` (WhatsApp Web, Chromium headless) |
| Date e fusi orari | `luxon` |
| Notifiche operative | `nodemailer` (SMTP opzionale, solo codici di stato) |
| AI | Ollama 0.12.8, profilo Compose `ai` |

> [!IMPORTANT]
> L'integrazione WhatsApp **non** usa l'API ufficiale WhatsApp Business Cloud: si basa su `whatsapp-web.js`. Compatibilità, restrizioni possibili e conformità ai termini del provider vanno valutate prima dell'uso.

```text
src/
  index.js          bootstrap, scheduler, shutdown, license monitor
  core/             logica conversazionale e prenotazione
  services/         Calendar (outbox, saga, sync), WhatsApp, waitlist, admin API, alert
  storage/          pool PostgreSQL, accesso ai dati
  licensing/        verifica licenza firmata e monitor
  observability/    contatori e trace
  security/         utilità HTTP
  ai/               integrazione Ollama (opzionale)
dashboard/          dashboard PHP e pagina dei telefoni
strumenti/          strumenti Windows e guida nel browser
scripts/db/         schema.sql idempotente e migrazioni
scripts/deploy/     bootstrap, doctor
scripts/release/    check, audit, packaging
```

## Servizi (Docker Compose)

Definiti in [`compose.yaml`](compose.yaml). Tutte le porte sono pubblicate solo su `127.0.0.1`. [`deploy/compose.telefoni.yaml`](deploy/compose.telefoni.yaml) aggiunge l'ingresso dei telefoni, se lo apri.

| Servizio | Immagine / ruolo | Note |
| --- | --- | --- |
| `postgres` | `postgres:16-alpine` | Volume `postgres_data`; healthcheck `pg_isready` |
| `bootstrap` | runtime locale, one-shot | Applica schema e configurazione, poi termina. `bot` e `dashboard` dipendono da `service_completed_successfully` |
| `bot` | runtime Node.js | `127.0.0.1:3000`, `/health`, `init: true`, `stop_grace_period: 30s`, `shm_size: 1gb` per Chromium |
| `dashboard` | `Dockerfile.dashboard` (PHP) | `127.0.0.1:8080`; raggiunge il bot via `BOT_API_INTERNAL=http://bot:3000` |
| `backup` | `postgres:16-alpine` | Loop di backup su `./runtime/backups` |
| `doctor` | profilo `tools` | `network_mode: none`, `read_only`, `cap_drop: ALL`, `no-new-privileges`; non scarica immagini, non tocca il DB né i provider |
| `ollama` | `ollama/ollama:0.12.8`, profilo `ai` | Attivabile con `ATTIVA_AI_LOCALE.bat` |

Il backup PostgreSQL non è cifrato di default; per l'esportazione cifrata su USB BitLocker usare `ESPORTA_BACKUP_CIFRATO_TECNICO.bat`.

## Modello dati e invarianti

Schema in [`scripts/db/schema.sql`](scripts/db/schema.sql): idempotente, non importa dati e non cancella record.

| Invariante | Implementazione |
| --- | --- |
| Nessuna sovrapposizione di appuntamenti attivi della stessa operatrice | `EXCLUDE USING gist (professional_id WITH =, tstzrange(start_time, end_time, '[)') WITH &&)` con predicato sugli stati attivi (`btree_gist`). Vale per **tutti** i writer: bot, dashboard, IVR. Intervalli semiaperti: due appuntamenti consecutivi sono ammessi |
| Su dati esistenti in conflitto l'installazione si interrompe | Nessuna cancellazione automatica |
| Prenotazioni multi-servizio | `appointment_services` con `duration_min`, `sort_order`; durate per operatrice in `professional_service_durations`; buffer post-trattamento `services.buffer_after_min` (0–180) |
| Prezzo coerente fra writer | Trigger `sync_service_price` mantiene `price` e `base_price` allineati |
| Slot in trattativa | `appointment_holds` con `expires_at` e stato `active/released/expired` |
| Un solo contatto per numero | Indici univoci parziali su `client_contacts` (`phone`, `whatsapp_chat`) |
| Calendario multiplo | `appointment_calendar.calendar_id`: le righe legacy non vincolate non vengono sincronizzate finché non sono verificate |
| Lista d'attesa con consenso | `waitlist_requests`: `expires_at <= consent_at + 30 giorni`; offerte uniche per `(request_id, start_time)` |
| Handoff operatore | `chat_handoffs`: pausa automatica 24 h; `chat_id` validato con regex |
| Squadra e telefoni | `team_members`, `team_pairings`, `team_devices`: ruoli e solo impronte di inviti e chiavi. `agenda_events`: chi ha cambiato cosa |
| Dati privacy | `privacy_requests` (accesso/cancellazione): riferimento cliente e hash, mai contenuto di chat |

La tabella `bookings` (JSONB) esiste per compatibilità con gli endpoint della dashboard PHP.

## Consistenza con Google Calendar

Non esiste una transazione ACID distribuita fra PostgreSQL e Google. Il sistema usa tre meccanismi complementari.

### 1. Transactional outbox

[`src/services/calendar-outbox.js`](src/services/calendar-outbox.js). Chi modifica un appuntamento accoda il job **nella stessa transazione**; la chiamata al provider avviene dopo ed è idempotente.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#a9dcc6", "primaryTextColor": "#000000", "primaryBorderColor": "#0b5c4b", "lineColor": "#0b5c4b", "edgeLabelBackground": "#ffc83d", "tertiaryTextColor": "#000000", "fontSize": "16px"}}}%%
stateDiagram-v2
    [*] --> pending: enqueue (stessa transazione dell'appuntamento)
    pending --> pending: errore ritentabile, backoff min(3600, 30·2^min(n,7)) s
    pending --> done: ack del provider (lease_token coincidente)
    pending --> attention: errore terminale o n ≥ 12
    done --> [*]
```

- Operazioni: `create`, `cancel`, `update`, `reschedule`. Payload ≤ 20 000 caratteri; intervallo di `reschedule` validato.
- **FIFO per `event_id`**: un job non è reclamabile finché esiste un job precedente dello stesso evento non `done`.
- Reclamo con `FOR UPDATE SKIP LOCKED` e lease di 2 minuti con **fencing token** (`lease_token` UUID): un worker scaduto non può chiudere il job di un worker successivo.
- Ritentabili: HTTP 408, 409, 425, 429, 500, 502, 503, 504 ed errori di rete. Terminali: 400, 401, 403, 422 e codici applicativi (`UNBOUND_CALENDAR`, `INVALID_APPOINTMENT`, `BOOKING_METADATA_MISSING`, `BOOKING_NO_LONGER_ACTIVE`).
- `cancel` tratta 404 come successo. L'eventuale offerta a un cliente in lista d'attesa parte solo **dopo** la conferma del provider.

### 2. Saga di compensazione

[`src/services/calendar-saga.js`](src/services/calendar-saga.js). Per le prenotazioni "Calendar-first" l'evento ha un id generato localmente e un record `pending` in `calendar_booking_sagas`. Se dopo 15 minuti l'evento non risulta collegato in `appointment_calendar`, il worker lo **cancella** (compensazione); se risulta collegato, la saga passa a `committed`. Backoff `min(3600, 60·2^min(n,6))` s; dopo 12 tentativi lo stato è `needs_attention`. È un meccanismo di recupero, non una transazione.

### 3. Sync in ingresso

`runCalendarSync` usa sync token incrementali (`calendar_sync_cursors`), registra i conflitti (`calendar_sync_conflicts`) e traccia solo metadati (`calendar_sync_audit`). Un ripristino da backup sospende i worker (`isCalendarPaused`) fino alla riconciliazione tecnica (`RIATTIVA_CALENDAR_TECNICO.bat`).


## Messaggistica WhatsApp

- **Deduplicazione durevole.** `whatsapp_message_inbox` conserva solo l'hash SHA-256 dell'id del messaggio (`processing` → `completed`, con lease); pulizia giornaliera dei completati.
- **Dispatcher con backpressure.** Coda limitata; i messaggi rifiutati per `queue_full` o `at_capacity` sono contati e loggati.
- **Readiness.** Gli handler sono registrati prima di `initialize()`, ma i messaggi sono accettati solo dopo l'evento nativo `ready` e il ricontrollo della licenza.
- **Tutto si legge.** Ogni messaggio in arrivo è registrato prima di qualsiasi risposta, anche quando il bot tace.
- **Computer spento.** Alla riaccensione si riprendono i messaggi non letti delle ultime 48 ore, mai al primo collegamento.
- **Handoff.** «Vorrei parlare con una persona» mette la chat in pausa e la porta in cima. Con la chat in pausa **tutte** le risposte automatiche sono soppresse, compreso `reset`.
- **Comandi dell'utente.** `privacy`/`informativa`; `cancella dati`/`elimina dati`/`delete my data` (cancella la cronologia locale della chat, non gli eventi Calendar né i dati presso WhatsApp); `annulla`/`reset`/`stop`/`ricomincia`.
- **Più servizi insieme.** «Taglio e piega» è un solo appuntamento con una sola persona. Si spegne con `MULTI_BOOKING_WHATSAPP_ENABLED=0`.
- **Approvazione.** Con `BOOKING_APPROVAL=1`, o da Impostazioni, la prenotazione tiene il posto ma resta `pending` finché qualcuno risponde dalla dashboard. Il cliente riceve l'esito.
- **Avvisi dalla dashboard.** Accettata, rifiutata, spostata, disdetta: il testo lo compone il bot dai dati salvati, e parte solo se l'appuntamento è davvero in quello stato.
- **Ritenzione.** Messaggi cancellati dopo `CHAT_RETENTION_DAYS` (default 90, intervallo 7–730).

## Squadra e telefoni

- **Ruoli.** Operatore vede la sua agenda, banco quella di tutti, titolare riceve anche i problemi tecnici. Il server li ricontrolla a ogni richiesta.
- **Ingresso separato.** La pagina dei telefoni ha un sito e una porta suoi: da lì dashboard, messaggi, impostazioni e database non esistono.
- **Inviti.** QR o codice, dieci minuti, una volta sola. «Scollega» spegne un telefono subito.
- **Avvisi per ruolo.** Su WhatsApp, dopo aver verificato il numero; mai di notte, più modifiche in un messaggio solo.
- **Limiti.** Solo sul Wi‑Fi dell'attività, con il computer acceso. Il collegamento non è cifrato: va usato un Wi‑Fi con password, non quello dei clienti.

Come è fatto e quali rischi sono stati valutati: [docs/SQUADRA.md](docs/SQUADRA.md).

## Numeri

[`src/services/analytics.js`](src/services/analytics.js) conta gli appuntamenti in PostgreSQL a ogni apertura della pagina, senza tabelle in più.

- **Fatti** sono gli appuntamenti già passati, esclusi disdetti, non venuti e richieste mai approvate.
- **Confronto.** Un mese in corso si confronta con gli stessi giorni di quello prima.
- **Quanto siete pieni.** Minuti occupati su minuti di lavoro nelle ultime otto settimane, con orari e squadra di adesso. Il consiglio compare da venti appuntamenti in su.
- **Clienti nuovi.** Quelli mai visti da synk: nei primi mesi lo sono quasi tutti, e la pagina lo dice.
- **Limiti.** La stima usa il listino di oggi, non è l'incasso. Niente nomi e niente confronti fra chi lavora. La vede chi entra nella dashboard dal computer, non dai telefoni.

## Scheduler e worker

Tutti i cicli sono in `src/index.js`. I cicli di recupero e sync Calendar hanno guardie anti-rientro; outbox, sync, promemoria, conferme e follow-up sono sospesi quando il Calendar è in pausa (`isCalendarPaused`).

| Ciclo | Periodo |
| --- | --- |
| Drain outbox Calendar | 15 s |
| Stato WhatsApp | 15 s |
| Healthcheck PostgreSQL | 30 s |
| Refresh cache prenotazioni, ultimo momento online, allarmi operativi | 60 s |
| Ricarica configurazione, servizi e impostazioni | 90 s |
| Sync Calendar in ingresso, recupero saga | 2 min |
| Avvisi a chi lavora, per ruolo | 20 s, mai di notte |
| Promemoria del giorno prima e del giorno stesso | 5 min, mai fra le 21 e le 8 |
| Follow-up recensioni | 30 min |
| Pulizia lista d'attesa | 1 h |
| Feste nazionali, retention chat, pulizia inbox | 24 h |
| Verifica licenza | `LICENSE_CHECK_INTERVAL_MINUTES` (default 15, 1–1440) |

La dashboard chiede le novità ogni 4 secondi a `/api/live`: tre letture su indice, un segnaposto e nient'altro.

**Shutdown.** Su `SIGINT`/`SIGTERM` il processo smette di accettare messaggi, attende fino a 12 s i messaggi in corso e forza l'uscita a 20 s. La saga copre i crash oltre la finestra di drain.

## Configurazione

Template in [`.env.example`](.env.example). Obbligatori all'avvio:

| Variabile | Requisito |
| --- | --- |
| `DATABASE_URL` | Connessione PostgreSQL |
| `CALENDAR_ID` | Calendario di default |
| `ADMIN_TOKEN` | Almeno 32 caratteri |
| `LICENSE_PUBLIC_KEY_PEM` o `LICENSE_PUBLIC_KEY_FILE` | Chiave pubblica per la licenza firmata |
| Credenziali Google | `GOOGLE_CREDENTIALS_JSON`, `GOOGLE_CREDENTIALS_B64`, `GOOGLE_APPLICATION_CREDENTIALS` oppure file in `DATA_DIR` |

Flag e parametri rilevanti: `CALENDAR_OUTBOX_ENABLED`, `CALENDAR_INBOUND_SYNC`, `CALENDAR_SYNC_CALENDARS`, `BOOKING_APPROVAL`, `REQUIRE_FINAL_CONFIRM`, `MULTI_BOOKING_WHATSAPP_ENABLED`, `SLOT_STEP_MINUTES`, `REMINDER_DAY_BEFORE`, `REMINDER_SAME_DAY`, `CONFIRM_LEAD_MINUTES`, `CHAT_RETENTION_DAYS`, `LICENSE_CHECK_INTERVAL_MINUTES`, `LICENSE_READ_GRACE_MINUTES`, `ADMIN_ALLOWED_ORIGINS`.

La licenza è un testo `LIC=` / `SIG=` verificato con la chiave pubblica e ricontrollato periodicamente; in caso di licenza non valida il processo termina.

## Privacy e sicurezza

- Non versionare né pacchettizzare `.env`, `setup/config.json`, `secrets/`, `runtime/`, sessioni, licenze e chiavi private.
- L'API amministrativa richiede `ADMIN_TOKEN`; la dashboard usa sessioni, CSRF e proxy server-side. Non esporre le porte interne: per i telefoni c'è un ingresso a parte.
- Gli allarmi SMTP contengono solo codici di stato, mai prenotazioni, numeri o chat. Le note cliente non sono esposte ad AI o servizi esterni.
- I backup contengono dati personali: servono cifratura, conservazione e ripristino concordati.
- Log e issue pubbliche non devono contenere numeri, conversazioni, QR, credenziali o dati cliente.
- Audit dipendenze al 30 dicembre 2026: 16 rilievi noti (8 elevati, 8 moderati, 0 critici). Vanno valutati e mitigati prima dell'uso con dati reali.

Dettagli: [SECURITY.md](SECURITY.md).

## Sviluppo e test

Prerequisito: Node.js 22 o 24.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check          # sintassi
npm test               # test Node
npm run audit:release  # audit di release
```

PHP 8.3 con `pdo_pgsql`, `curl`, `sodium`:

```sh
npm run check:php
npm run test:php
```

Integrazione (richiede un PostgreSQL **dedicato e cancellabile** `synk_test`; lo script può resettare lo schema `public`, **non usarlo mai con il database vero**):

```sh
TEST_DATABASE_URL=postgresql://synk_test:synk_test@127.0.0.1:5432/synk_test \
SYNK_TEST_DB_ALLOW_RESET=1 npm run test:integration
```

Le conversazioni del bot si provano in `tests/integration/conversation.mjs`: bot e PostgreSQL veri, finti solo Google e WhatsApp.

Altri script: `npm run doctor` (diagnostica installazione), `npm run db:init`, `npm run release:package`.

Questi comandi verificano il codice, non avviano un'installazione configurata e non dimostrano la disponibilità dei provider.

## Installazione su Windows

Una guida nel browser fa quasi tutto, ma servono Docker Desktop / WSL2, licenza firmata/HWID e credenziali Calendar. Partire da [PRIMO_AVVIO.txt](PRIMO_AVVIO.txt), poi [Primi passi](deploy/PRIMI_PASSI.md), [LEGGIMI.txt](LEGGIMI.txt), [RELEASE.md](RELEASE.md) e [COLLAUDO.md](COLLAUDO.md).

| Operazione | Entrypoint |
| --- | --- |
| Installazione, accendi e spegni, telefoni, controllo | `INSTALLA_SYNK.bat` |
| Ogni giorno | Icona sul desktop o `AVVIA_SYNK.bat` |
| Console per tecnici | `INSTALLA_SYNK.bat tecnico` |
| Aggiornamento tecnico | `AGGIORNA_SYNK_TECNICO.bat` |
| Ripristino sospeso | `RIPRISTINA_BACKUP.bat` |
| Riconciliazione Calendar | `RIATTIVA_CALENDAR_TECNICO.bat` |
| Esportazione USB BitLocker | `ESPORTA_BACKUP_CIFRATO_TECNICO.bat` |
| AI locale opzionale | `ATTIVA_AI_LOCALE.bat` |

**Non eseguire `docker compose down -v` con dati veri.** Il rollback del codice non annulla una migrazione del database. Per la migrazione WhatsApp seguire [WHATSAPP_MIGRATION.md](docs/WHATSAPP_MIGRATION.md).

## Stato della release

| Aspetto | Stato |
| --- | --- |
| Versione | `1.5.0` |
| Pacchetti | [GitHub Releases](https://github.com/oakvx/synk/releases), pubblicate a mano. [Procedura](RELEASE.md) |
| Test (snapshot del 30 dicembre 2026) | 476 test Node, 100 di integrazione su PostgreSQL vero (59 conversazioni e processo del bot, 17 dashboard PHP, 12 squadra e telefoni, 7 database, 5 numeri), 25 controlli PHP: tutti superati. Non è un test sul PC di un'attività |
| Copertura aggiuntiva | Setup Windows, checklist, diagnosi offline, backup/restore su DB sintetico |
| Ancora da fare | Collaudo con WhatsApp, Google Calendar, SMTP, telefoni su una rete vera, Windows e procedure di ripristino reali |

Lo snapshot dei test è una fotografia, non un badge live.

## Licenza

**synk è a pagamento per tutti.** Privati, professionisti, aziende e associazioni: per installarlo o usarlo, anche solo in prova, serve una licenza scritta sottoscritta con me. Non esiste un uso gratuito e **non è open source**: il codice si può leggere, non usare. A chi ha la licenza rilascio a mano il file di attivazione firmato, senza il quale synk non parte. Il prezzo si concorda, non c'è un listino. Termini completi: [LICENSE.md](LICENSE.md). Licenze di terzi: [THIRD_PARTY_NOTICES.md](deploy/THIRD_PARTY_NOTICES.md).

Vuoi una demo o la licenza? [Scrivimi dal sito](https://oakvx.github.io/synk/#demo) o a [oakvx7@gmail.com](mailto:oakvx7@gmail.com). Gli issue servono solo per i problemi: sono pubblici, quindi niente contatti, dati di clienti o credenziali.

## Documentazione

| Argomento | Riferimento |
| --- | --- |
| Indice completo | [docs/README.md](docs/README.md) |
| Marchio e immagini | [docs/brand/README.md](docs/brand/README.md) |
| Installazione | [LEGGIMI.txt](LEGGIMI.txt) · [Primi passi](deploy/PRIMI_PASSI.md) |
| Release e collaudo | [RELEASE.md](RELEASE.md) · [COLLAUDO.md](COLLAUDO.md) |
| Squadra, telefoni e guida | [SQUADRA.md](docs/SQUADRA.md) |
| Migrazione WhatsApp | [WHATSAPP_MIGRATION.md](docs/WHATSAPP_MIGRATION.md) |
| Sicurezza | [SECURITY.md](SECURITY.md) |
| Licenza | [LICENSE.md](LICENSE.md) |
| Changelog | [CHANGELOG.md](CHANGELOG.md) |
| CI | [ci.yml](.github/workflows/ci.yml) · [release.yml](.github/workflows/release.yml) |
