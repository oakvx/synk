# Squadra, telefoni e guida nel browser

Come funzionano le novità della 1.4 e perché sono fatte così. Per usarle bastano la dashboard e [Primi passi](../deploy/PRIMI_PASSI.md); questo documento è per chi mette le mani nel codice o deve valutare i rischi.

## Chi vede cosa

| Ruolo | Dal telefono | Avvisi su WhatsApp |
| --- | --- | --- |
| Operatore | La sua agenda: segna, sposta, disdice, chiude i suoi lavori. Dei clienti vede il nome e le ultime quattro cifre | Quello che cambia nella sua agenda |
| Banco | L'agenda di tutti, i numeri interi, le richieste da confermare | Nuovi, spostati, disdetti, richieste, chi vuole parlare con una persona |
| Titolare | Come il banco | Come il banco, più i problemi con Google Calendar |

I ruoli si danno dalla dashboard, in Attività, Squadra. Dal telefono non si arriva mai a messaggi dei clienti, impostazioni, prezzi o copie di sicurezza: non sono nascosti, quell'ingresso non li serve proprio. Chi riceve cosa lo decide la vista `team_news` nel database, la stessa per WhatsApp e per la pagina «Novità» del telefono.

Ogni modifica all'agenda lascia una riga in `agenda_events`: chi l'ha fatta e da dove (computer, telefono, WhatsApp, Google). È il registro «Chi ha fatto cosa»; si conserva per 180 giorni.

## Come entra un telefono

1. Dalla guida si apre l'ingresso: «Apri ai telefoni». Windows chiede il permesso una volta.
2. La dashboard mostra due QR. Il primo collega il telefono al Wi‑Fi (facoltativo: la password del Wi‑Fi diventa un'immagine nella pagina e non viene salvata). Il secondo è personale.
3. Il QR personale vale 10 minuti e una volta sola. Chi non può inquadrarlo scrive l'indirizzo e otto lettere; dopo cinque errori si aspetta.
4. Il telefono riceve una chiave in un cookie `HttpOnly`, `SameSite=Strict`. Dura 30 giorni dall'ultimo uso, al massimo quattro telefoni a persona. «Scollega» la spegne subito.

Nel database restano solo le impronte SHA‑256 di inviti e chiavi. Il codice nel QR sta dopo il cancelletto dell'indirizzo: il browser non lo manda al server e la pagina lo toglie appena letto.

Per gli avvisi su WhatsApp la persona scrive il suo numero e poi il codice che riceve lì: così nessuno può far arrivare l'agenda a un numero altrui. Più modifiche di fila diventano un messaggio solo, mai di notte.

## L'ingresso sulla rete

Dashboard, bot e database restano su `127.0.0.1`. L'ingresso dei telefoni è un sito Apache a parte (`deploy/telefoni.conf`, porta 8081 nel container) che serve soltanto `dashboard/phone.php` e i file della pagina. Di serie non è pubblicato: lo aggiunge `deploy/compose.telefoni.yaml`, attivato nel `.env` dalla guida, sulla prima porta libera fra 8787 e 8797.

| Che cosa può andare storto | Che cosa c'è |
| --- | --- |
| Qualcuno sulla stessa rete prova ad aprire la dashboard | Da quella porta non esiste: ogni altro indirizzo risponde 404 |
| Qualcuno prova a indovinare un codice | Otto lettere su 31, 10 minuti di vita, cinque tentativi; i token del QR sono di 128 bit |
| Un sito aperto sul telefono prova a usare la sessione | Cookie `SameSite=Strict`, controllo di `Origin` e `Sec-Fetch-Site`, intestazione propria su ogni scrittura |
| Un nome di dominio punta all'indirizzo locale (DNS rebinding) | Si risponde solo a indirizzi numerici privati |
| La porta viene aperta su Internet dal router | Un indirizzo pubblico nella richiesta viene rifiutato; resta comunque da non fare |
| Il computer va in un hotel o in fiera | Regola di Windows: permesso solo dalla rete locale su reti private, blocco esplicito su quelle pubbliche |
| Un telefono si perde, una persona se ne va | «Scollega» dalla dashboard; togliere la persona spegne anche i suoi telefoni |
| Chi lavora si passa appuntamenti di altri o cambia ruolo | Il server ricontrolla ruolo e proprietà a ogni richiesta, dentro la transazione |

**Quello che non c'è, detto chiaro.** Il collegamento fra telefono e computer è `http`, non cifrato: chi ha la password dello stesso Wi‑Fi e gli strumenti giusti può leggere il traffico e copiare la chiave di un telefono. Per questo va usato il Wi‑Fi dell'attività, protetto da password, non quello dei clienti. Un certificato valido per un indirizzo locale non esiste senza installare qualcosa su ogni telefono: si è preferito dirlo che nasconderlo. Per l'uso da fuori serve un progetto diverso, non questa porta.

Funziona solo in sede e con il computer acceso. Se il router cambia indirizzo al computer i telefoni vanno ricollegati: conviene riservarglielo nelle impostazioni del router.

## La guida nel browser

`INSTALLA_SYNK.bat` avvia `strumenti/guida.ps1`, una pagina servita da PowerShell su `127.0.0.1`, porta a caso. Niente da installare e nessuna finestra nera.

- Ogni apertura ha una chiave a 256 bit, passata dopo il cancelletto dell'indirizzo e richiesta a ogni chiamata. Si controllano anche `Host` e `Origin`.
- Serve solo un elenco chiuso di file. Licenza, chiavi e token non vengono mai restituiti; la password della dashboard solo premendo «Fammela vedere».
- Gli appunti della guida stanno in `runtime/setup-state/`, senza password, e spariscono a installazione finita.
- I lavori lunghi girano in un processo nascosto (`strumenti/lavoro.ps1`), uno alla volta: chiudere la pagina non li ferma.
- La guida si chiude dopo dieci minuti che nessuno la usa. synk resta acceso: sono i container di Docker a lavorare, non la guida.
- L'unico file che gira da amministratore è `strumenti/firewall.ps1`: crea o toglie due regole con il nome di synk, e basta.

La console resta per i tecnici con `INSTALLA_SYNK.bat tecnico`. Guida e console usano le stesse funzioni.

## Dove sta il codice

| Parte | File |
| --- | --- |
| Tabelle, registro, vista degli avvisi | `scripts/db/schema.sql`, blocco «synk 1.4» |
| Persone, inviti, telefoni | `dashboard/api/team.php` |
| Ingresso dei telefoni | `dashboard/phone.php`, `dashboard/api/phone-router.php`, `dashboard/assets/phone.js` |
| Avvisi per ruolo | `src/services/team-notices.js` |
| Rete e firewall | `strumenti/telefoni.ps1`, `strumenti/firewall.ps1` |
| Guida | `strumenti/guida.ps1`, `strumenti/guida-api.ps1`, `strumenti/guida/` |

## Rimandati

Ferie chieste dal telefono con approvazione, scambio di un appuntamento fra due persone.
