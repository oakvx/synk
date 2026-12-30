**Torna la pagina dei numeri:** come va il mese, i servizi più richiesti e i momenti da riempire. Tutte le novità sono in `CHANGELOG.md`.

### Licenza

**synk è a pagamento per tutti**, anche per uso privato: serve una licenza sottoscritta con il titolare prima di installarlo. Scaricare lo ZIP non dà il diritto di usarlo, e senza il file di attivazione il programma non parte. Termini in `LICENSE.md`. Per averla: oakvx7@gmail.com oppure https://oakvx.github.io/synk/#accordo

### Installazione

1. Scarica `synk-<versione>.zip` e confronta lo SHA256 con il file `.zip.sha256`. Il checksum rileva corruzioni, non è una firma.
2. Estrai tutto in una cartella Windows fissa, fuori da OneDrive.
3. Leggi `PRIMO_AVVIO.txt` e fai doppio clic su `INSTALLA_SYNK.bat`: la guida si apre nel browser.

Servono Docker Desktop con WSL2, i file di attivazione e un service account Google. Nello ZIP non ci sono credenziali, licenze o dati di clienti.

### Prima di usarlo con clienti veri

- Completa `COLLAUDO.md` sul PC dell'attività. I test automatici simulano WhatsApp e Google: il collaudo con i servizi reali non è stato ancora fatto.
- L'ingresso dei telefoni è facoltativo e va usato solo sul Wi-Fi dell'attività: il collegamento non è cifrato.
- WhatsApp è collegato tramite `whatsapp-web.js`, che non è l'API ufficiale.
- Alcune dipendenze hanno avvisi di sicurezza aperti, nessuno critico: vedi `SECURITY.md`.
- Da una versione 1.x-rc non si aggiorna in automatico: vedi `RELEASE.md`.
