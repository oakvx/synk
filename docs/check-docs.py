#!/usr/bin/env python3
"""Controlli senza rete su documenti, immagini e licenza. Nessun pacchetto da installare."""
from pathlib import Path
from urllib.parse import unquote, urlsplit
import re
import json
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DOCUMENTS = [ROOT / name for name in ('README.md', 'LICENSE.md', 'SECURITY.md', 'RELEASE.md', 'docs/README.md', 'docs/brand/README.md', 'docs/WHATSAPP_MIGRATION.md', 'docs/SQUADRA.md', 'deploy/PRIMI_PASSI.md')]
ASSETS = ROOT / 'assets'
IMAGES = ROOT / 'docs/assets'
checks = 0


def check(condition, message):
    global checks
    if not condition:
        raise AssertionError(message)
    checks += 1


def headings(content):
    result = set()
    for heading in re.findall(r'^#{1,6}\s+(.+)$', content, re.M):
        heading = re.sub(r'[^\w\- ]', '', heading.lower()).strip()
        result.add(re.sub(r'\s+', '-', heading))
    return result


for document in DOCUMENTS:
    content = document.read_text(encoding='utf-8')
    references = re.findall(r'(?:src|href)=["\']([^"\']+)["\']', content)
    references += re.findall(r'!?\[[^\]\n]*\]\(([^)\s]+)\)', content)
    for reference in references:
        parts = urlsplit(reference)
        if parts.scheme or parts.netloc:
            continue
        target = (document.parent / unquote(parts.path)).resolve() if parts.path else document
        check(target.is_relative_to(ROOT), f'Local reference escapes repository: {reference}')
        check(target.exists(), f'{document.name}: missing local reference {reference}')
        if parts.fragment and target.suffix == '.md':
            check(unquote(parts.fragment) in headings(target.read_text(encoding='utf-8')), f'Missing heading: {reference}')

svgs = sorted(ASSETS.glob('*.svg'))
expected = {'logo.svg', 'icona.svg', 'simbolo.svg', 'simbolo-su-nero.svg', 'synk.svg', 'synk-su-bianco.svg', 'synk-su-nero.svg'}
check({asset.name for asset in svgs} == expected, 'assets/: rigenera il marchio con node docs/brand/build.mjs')
previews = sorted(IMAGES.glob('*.webp'))
check({asset.name for asset in IMAGES.iterdir()} == {'copertina.png', 'anteprima-social.png', 'marchio.png', 'schema.png', 'agenda.webp', 'agenda-scura.webp', 'messaggi.webp', 'numeri.webp', 'telefono.webp'}, 'docs/assets: rigenera con --images')
for asset in svgs:
    content = asset.read_text(encoding='utf-8')
    tree = ET.fromstring(content)
    check(tree.tag == '{http://www.w3.org/2000/svg}svg', f'Not SVG: {asset.name}')
    check(tree.attrib.get('role') == 'img' and tree.attrib.get('aria-label') == 'synk', f'Missing accessible name: {asset.name}')
    check('viewBox' in tree.attrib, f'Missing viewBox: {asset.name}')
    check(not re.search(r'<(?:script|foreignObject)\b|\son[a-z]+\s*=', content, re.I), f'Active content: {asset.name}')
    check(not re.search(r'(?:href|src)\s*=|@import|url\((?!#)', content, re.I), f'External/embedded resource: {asset.name}')
    check(asset.stat().st_size < 32 * 1024, f'Unexpectedly large vector asset: {asset.name}')
for asset in previews:
    data = asset.read_bytes()
    check(data[:4] == b'RIFF' and data[8:12] == b'WEBP', f'Invalid WebP header: {asset.name}')
    check(len(data) < 1024 * 1024, f'Preview exceeds README size budget: {asset.name}')

readme = DOCUMENTS[0].read_text(encoding='utf-8')
check(bool(re.search(r'\bnon\s+(?:è\s+)?open\s+source\b', readme, re.I)), 'Chosen proprietary licensing status must remain explicit')
check('fixture sintetiche' in readme, 'Rendered previews must disclose synthetic data')
check('non un badge live' in readme or 'non è un badge live' in readme, 'CI/audit snapshot must not look live')
license_text = (ROOT / 'LICENSE.md').read_text(encoding='utf-8')
check('Non è una licenza open source' in license_text, 'Custom license must not be presented as open source')
check('Ogni uso di synk richiede una licenza a pagamento, sottoscritta con il titolare' in license_text, 'Paid signed license for every use missing')
check('Non esiste un uso gratuito' in license_text and 'non esiste un uso gratuito' in readme.lower(), 'License and README must both exclude free use')
check('file di attivazione firmato' in readme, 'Signed activation must remain explicit')
for name in ('README.md', 'LEGGIMI.txt', 'PRIMO_AVVIO.txt', 'deploy/PRIMI_PASSI.md', '.github/release-notes.md', 'index.html', 'SECURITY.md'):
    text = (ROOT / name).read_text(encoding='utf-8')
    check('a pagamento per tutti' in text, f'{name}: paid license not stated')
    check(not re.search(r'(?:uso|privat\w+)[^.\n]{0,60}gratuit[oa]\b', text.replace('Non esiste un uso gratuito', ''), re.I), f'{name}: old free private use still mentioned')
check('github/stars/oakvx/synk' in readme, 'GitHub badges must target this repository')
check('visitor-badge.laobi.icu' not in readme or 'non** equivale' in readme or 'non equivale' in readme, 'If reintroduced, external visit counter must not masquerade as official traffic')
package = json.loads((ROOT / 'package.json').read_text())
lock = json.loads((ROOT / 'package-lock.json').read_text())
check(package.get('license') == 'SEE LICENSE IN LICENSE.md', 'npm metadata must point to the custom license')
check(lock['packages'][''].get('license') == package['license'], 'Lockfile license must match package metadata')
check(package.get('private') is True, 'Accidental npm publication protection changed')
check(package['dependencies'].get('whatsapp-web.js') == '1.34.7', 'Migrated SDK/version missing')
check(package['dependencies'].get('qrcode') == '1.5.4', 'Explicit QR encoder/version missing')
check(not any('@open-wa/' in name for name in lock['packages']), 'OpenWA remains in the install graph')
check('whatsapp-web.js@1.34.7' in readme and 'WHATSAPP_MIGRATION.md' in readme, 'Current provider and migration documentation must be explicit')
check('WhatsApp non è stato convalidato su una sessione reale' in readme or 'collaudo WhatsApp reale resta da fare' in readme, 'Do not claim live provider acceptance')
squad = (ROOT / 'docs/SQUADRA.md').read_text(encoding='utf-8')
for name, text in {'docs/SQUADRA.md': squad, 'SECURITY.md': (ROOT / 'SECURITY.md').read_text(encoding='utf-8'), 'deploy/PRIMI_PASSI.md': (ROOT / 'deploy/PRIMI_PASSI.md').read_text(encoding='utf-8')}.items():
    check('non cifrato' in text or 'non è cifrato' in text, f'{name}: the phones link is plain http and must say so')
print(f'PASS: {checks} documentation checks; {len(svgs)} self-contained SVGs, {len(previews)} WebP previews, local links and README anchors verified.')
