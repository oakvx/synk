# Documentazione tecnica di synk

Questa cartella contiene il materiale di **sviluppo, progettazione e audit**.
Non entra nel pacchetto runtime per Windows. Per avviare il bot utilizzare
i documenti della radice del repository e il wizard `INSTALLA_SYNK.bat`.

## Percorsi

| Area | Dove | Funzione |
| --- | --- | --- |
| Prima installazione e uso | [PRIMO_AVVIO.txt](../PRIMO_AVVIO.txt), [LEGGIMI.txt](../LEGGIMI.txt), [deploy/PRIMI_PASSI.md](../deploy/PRIMI_PASSI.md) | Guide incluse nello ZIP |
| Releases e aggiornamenti | [RELEASE.md](../RELEASE.md) | Pacchetto, pubblicazione, aggiornamento e ripristino |
| Collaudo e sicurezza | [COLLAUDO.md](../COLLAUDO.md), [SECURITY.md](../SECURITY.md) | Vincoli di utilizzo e dati |
| Licenza | [LICENSE.md](../LICENSE.md) | A pagamento per tutti |
| Squadra, telefoni e guida | [SQUADRA.md](SQUADRA.md) | Ruoli, ingresso dei telefoni, rischi valutati |
| WhatsApp | [WHATSAPP_MIGRATION.md](WHATSAPP_MIGRATION.md) | Migrazione tecnica |
| Marchio, immagini e schermate | [brand/README.md](brand/README.md) | Come si usa e come si rigenera tutto |

## Confini del repository

- `src/` — bot Node.js, intent, conversazioni e integrazioni.
- `dashboard/`, `dashboard.php`, `bridge.php` — frontend e backend PHP; `dashboard/phone.php` è l'ingresso dei telefoni.
- `scripts/db/`, `scripts/deploy/` — schema, migrazioni e bootstrap.
- `scripts/release/` — verifica della allowlist, ZIP e checksum.
- `deploy/`, `strumenti/` — Docker, strumenti PowerShell per Windows e guida nel browser (`strumenti/guida/`).
- `assets/` — risorse usate dal runtime. **Non** confondere con `docs/assets/`.
- `docs/brand/` — il generatore del marchio; `docs/assets/` — le immagini che produce.
- `tests/` — test automatici.
- `.github/workflows/` — CI a ogni push, pubblicazione delle release solo a mano.

I file `.env`, `runtime/`, `secrets/` e `setup/config.json` con dati reali
non devono essere versionati. Il pacchetto pubblicabile è costruito da una
**allowlist**, non clonando tutto l'albero Git.
