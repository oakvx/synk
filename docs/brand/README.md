# Marchio

![Tavola del marchio: logo, varianti, colori, carattere e icone](../assets/marchio.png)

Il simbolo è lo **spillone da banco** dove finivano tutti i foglietti: «Gianfranca giov??», «richiamare Piero». Vale per qualunque attività che prende appuntamenti, e nella dashboard è lo stesso disegno a riempirsi: ogni lavoro finito ci si infilza sopra.

| Colore | Codice | Nella dashboard |
| --- | --- | --- |
| Verde acqua | `#a9dcc6` | il banco, cioè lo sfondo |
| Bottiglia | `#0b5c4b` | sfondi scuri |
| Bianco | `#ffffff` | foglietto confermato |
| Giallo | `#ffc83d` | aspetta un tuo sì |
| Rosso | `#ee4b2b` | appena arrivato, oppure qualcosa non va |
| Nero | `#000000` | l'isola, i comandi, il testo |

- **Carta squadrata, comandi a pillola.** Quello che è un dato è un foglietto con gli angoli vivi, quello che si preme è tondo come l'isola.
- **Storto vuol dire in movimento.** I foglietti sono inclinati solo mentre volano o quando ci passi sopra. In agenda stanno dritti.
- **Carattere:** Onest, 700 per i titoli e 450 per il testo. Maiuscole e spaziatura normali.
- **Icona:** sotto i 48 pixel si usa `logo.svg`, con due foglietti e l'asta più spessa. Sopra, `icona.svg`.
- Il nome si scrive **synk**, minuscolo anche a inizio frase.

## File

| File in `assets/` | Quando |
| --- | --- |
| `synk.svg` | logo su verde acqua |
| `synk-su-bianco.svg`, `synk-su-nero.svg` | logo su bianco e su nero |
| `simbolo.svg`, `simbolo-su-nero.svg` | solo lo spillone |
| `icona.svg`, `logo.svg` | icona grande e icona piccola, scheda del browser compresa |

## Rigenerare

Tutto nasce da [`mark.mjs`](mark.mjs): non si ritoccano i file a mano.

```sh
node docs/brand/build.mjs            # marchio in assets/
node docs/brand/build.mjs --images   # anche copertina, anteprima social, tavola, schema e schermate
```

Per le immagini serve Chromium: se non è quello di Puppeteer, indicalo con `CHROME_PATH`. Le schermate sono la dashboard vera con un'officina inventata ([`fixtures.mjs`](fixtures.mjs)). `anteprima-social.png` va caricata a mano su GitHub, in Settings, Social preview.

La scritta a penna delle immagini è Nanum Pen Script (NHN Corporation, SIL Open Font License 1.1) e non entra nel prodotto. Onest è sotto la stessa licenza, riportata in [THIRD_PARTY_NOTICES.md](../../deploy/THIRD_PARTY_NOTICES.md).
