# Release, aggiornamento e ripristino

## 1. Pubblicare una versione

Le release si pubblicano **solo a mano**. Un push su `master` esegue la CI e non pubblica nulla.

1. Aggiornare la versione: `npm version X.Y.Z --no-git-tag-version --ignore-scripts`, poi `CHANGELOG.md` e i titoli di `LEGGIMI.txt`, `PRIMO_AVVIO.txt`, `COLLAUDO.md` e README.
2. Unire su `master` con la CI verde.
3. GitHub → Actions → [Release](.github/workflows/release.yml) → Run workflow, da `master`:

| Modalità | Risultato |
| --- | --- |
| `artifacts-only` (predefinita) | Test e pacchetto scaricabile dall'esecuzione, nessuna release |
| `draft` | Bozza `vX.Y.Z`, da rileggere e pubblicare da GitHub |
| `release` | Release pubblica `vX.Y.Z`, indicata come Latest |

Una versione `X.Y.Z-rc.N` viene sempre segnata come prerelease. Un tag pubblicato non si sposta e non si sovrascrive: per correggere si pubblica una versione nuova. Il workflow si ferma se fallisce un test, se l'audit trova un rilievo critico o se il pacchetto non corrisponde al commit.

## 2. Che cosa contiene

- `synk-X.Y.Z.zip` — ZIP piatto con launcher, bot, dashboard, Docker/Compose, guide e licenza.
- `synk-X.Y.Z.zip.sha256` — checksum: controlla l'integrità, **non è una firma**.
- `RELEASE-MANIFEST.json` — commit e hash di ogni file.

Il pacchetto segue una allowlist (`scripts/release/layout.mjs`) che esclude `.git`, `.env`, `setup/config.json`, `runtime/`, `secrets/`, sessioni e database. Un pacchetto pubblicato è scaricabile da chiunque, ma usarlo richiede la licenza a pagamento e il file di attivazione: vedi [LICENSE.md](LICENSE.md). Chiavi e licenze firmate restano fuori dal repository.

## 3. Generare il pacchetto in locale

```sh
npm ci --ignore-scripts
npm run audit:release
npm run release:package
```

I file finiscono in `artifacts/`.

## 4. Installazione e aggiornamento

Estrarre tutto in una cartella Windows locale dedicata e fissa (evitare cartelle
condivise o sincronizzate). `INSTALLA_SYNK.bat` apre la guida nel browser:
squadra, servizi e orari, i tre file privati, CALENDAR_ID/APP_HWID e password. Non
servono JSON manuali o Node/PHP sul PC. `INSTALLA_SYNK.bat tecnico` apre la console.
Il doctor Docker è read-only, senza rete o dipendenze avviate e usa il verificatore
di produzione prima del bootstrap. Il bootstrap verifica realmente firma e HWID.
`deploy/PRIMI_PASSI.md` è incluso nello ZIP e nei percorsi già consentiti dall'updater.

La console include diagnostica, finestra password mascherata, report assistenza
locale status-only e autostart per utente opt-in dopo login. Il report non carica
nulla e non contiene log grezzi/segreti. La finestra non cancella cronologia
appunti/cloud Windows. Il recupero del file iniziale e la correzione dei file
privati sono consentiti solo prima del marker import; conservano backup privati.
La correzione verifica il file e ripristina l'originale se rifiutato, senza avviare
servizi. Dopo import, rinnovi/rotazioni richiedono una procedura tecnica.

Un progetto Docker già appartenente a un'altra cartella viene bloccato. L'avvio
quotidiano `AVVIA_SYNK` non esegue build o pull. Credenziali esistenti
e password database non sono rigenerate automaticamente. Dopo un restore la
sospensione Calendar continua a prevalere: un avvio non la rimuove.
Il provider è whatsapp-web.js 1.34.7 con LocalAuth. Chromium usa argomenti
espliciti, senza bypass TLS/CSP o sandbox impliciti. Se la sandbox non parte sullo specifico host Docker/WSL2, fermare il
collaudo e far valutare al tecnico l’isolamento del container/VM. Non aggiungere
privilegi ampi o disabilitare la sandbox automaticamente. L’eventuale
`CHROME_NO_SANDBOX=1` è un opt-in tecnico che riduce l’isolamento e va valutato
consapevolmente, mai un’impostazione implicita dell’installazione.

**Aggiornamento da OpenWA:** la nuova libreria non legge il vecchio formato.
Fermare la vecchia istanza, conservare backup e file preesistenti e associare un
nuovo QR da Impostazioni. Non avviare due bot sullo stesso account. Il profilo
LocalAuth è in `runtime/session/whatsapp-web.js/session-whatsapp-ai/` nel deploy
Compose; la cache è nella sottocartella `web-cache/`. `destroy()` conserva il
profilo: non usare `logout()` come arresto. I backup PostgreSQL non includono
questi file o i segreti. Un rollback del codice non garantisce che WhatsApp
accetti ancora la vecchia sessione.

Il nuovo `deploy/THIRD_PARTY_NOTICES.md` conserva Apache-2.0/MIT dei componenti
introdotti. Si trova sotto un percorso già ammesso dall’updater Windows: non
richiede di allargare la allowlist ai dati privati. La guida estesa è in
`docs/WHATSAPP_MIGRATION.md` nel repository (i documenti `docs/` non sono nello
ZIP runtime). Collaudare QR, riavvio, revoca, LID se disponibili e presa in carico.
Un invio dall’esito incerto non va ritentato automaticamente: verificare prima
WhatsApp. Il passaggio non cambia le verifiche di licenza firmata/HWID.

Le password casuali vengono generate solo per i valori mancanti/dimostrativi,
mai ruotando alla cieca una password di database esistente:
conservare la password dashboard nel gestore password dell'attività. Lo script non
rimpiazza una configurazione privata esistente. Docker Desktop deve essere
attivo, con motore Linux/WSL2 e avvio dopo il login Windows.

**Dalla 1.4.0 alla 1.5.0:** si aggiorna con `AGGIORNA_SYNK_TECNICO.bat`. Il database non
cambia: la pagina Numeri conta gli appuntamenti che ci sono già.

**Dalla 1.3.0 alla 1.4.0:** si aggiorna con `AGGIORNA_SYNK_TECNICO.bat`. Lo schema
aggiunge solo tabelle nuove. Chi ha già appuntamenti non rivede la pagina iniziale.
I telefoni restano chiusi finché non si apre l'ingresso dalla guida. Il vecchio
collegamento di accensione automatica continua a funzionare: riattivandolo dalla
guida viene sostituito con quello senza finestra.

**Da una versione 1.x-rc:** il vecchio updater rifiuta questo ZIP, perché non
riconosce né il numero di versione stabile né i nuovi launcher. Non eliminare
cartelle, volumi o dati e non aggirare il controllo: serve una migrazione
assistita, con backup e verifica di credenziali, PostgreSQL, sessione WhatsApp
e collegamenti Windows. Un vecchio collegamento di autostart compare come
`legacy`: dal menu si aggiorna con l'opzione 6 o si toglie con la 7.

Per aggiornare: avviare `AGGIORNA_SYNK_TECNICO.bat`, indicare ZIP e SHA256 ottenuto
dal canale ufficiale e confermare. Lo script convalida il manifest prima di
fermare i servizi, crea un backup PostgreSQL e una copia del codice, conserva
`.env`, `setup/config.json`, `runtime/`, `secrets/`, `.git` e volumi Docker.
Non supporta ZIP con una cartella contenitore. Mai `docker compose down -v`.

Se il deploy fallisce, viene tentato il rollback del **codice**. Se è già stato
tentato il bootstrap/migrazione DB, i servizi restano fermi e viene mantenuta
una sospensione: le migrazioni NON sono annullate e serve una verifica tecnica.
Il healthcheck non certifica la connessione WhatsApp: verificarla in dashboard.

## 5. Ripristino e riconciliazione Calendar

Provare prima solo su un PC di collaudo. Lo script:

1. acquisisce un mutex locale e scrive il flag persistente di sospensione;
2. ferma bot, dashboard e backup; crea un backup di sicurezza;
3. controlla il dump e tenta un restore PostgreSQL transazionale;
4. mette le vecchie operazioni outbox in `attention`, le saghe in
   `needs_attention` e azzera i cursori di sync, senza riprodurre i job vecchi;
5. lascia i servizi applicativi fermi e le prenotazioni sospese.

Dopo il restore confrontare manualmente ogni evento con Google, risolvere
orfani/mancanze/conflitti e annotare gli interventi. Se il DB è sano,
`AVVIA_SYNK.bat` permette la consultazione con il flag ancora presente: i worker
Calendar e le prenotazioni rimangono bloccati. Non eseguire SQL massivi che
rimettono indiscriminatamente in coda i job `attention`.

`RIATTIVA_CALENDAR_TECNICO.bat` richiede la conferma testuale
`CALENDAR VERIFICATO`, verifica l’avvio dei servizi e rimuove il flag solo alla
fine; le operazioni da verificare non vengono automaticamente risolte. Attendere
una nuova sync entrante e guardare Impostazioni, Da controllare. Un errore dopo il
tentativo di restore non comporta mai un riavvio automatico.

## 6. Backup su USB

`ESPORTA_BACKUP_CIFRATO_TECNICO.bat` richiede Windows con cmdlet BitLocker e
permessi sufficienti (può servire l’esecuzione come amministratore), un disco USB
identificabile, totalmente cifrato e con protezione attiva. Rifiuta la copia se
non può verificarlo. Confronta SHA256 della copia prima di completarla.
I backup locali e i download browser non sono autonomamente cifrati: proteggere
anche il PC con BitLocker e custodire separatamente la chiave di recupero.
