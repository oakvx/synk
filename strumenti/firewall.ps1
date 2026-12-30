param([ValidateRange(1024,65535)][int]$Port = 8787, [switch]$Togli)
# L'unico file che gira da amministratore. Fa solo questo: due regole del firewall di Windows con il
# nome di synk. Non legge ne scrive file, non cambia il tipo di rete, non tocca le regole di altri.
$ErrorActionPreference = 'Stop'
try {
    Get-NetFirewallRule -Name 'synk-telefoni*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    if (-not $Togli) {
        New-NetFirewallRule -Name 'synk-telefoni' -DisplayName 'synk: telefoni sul Wi-Fi dell''attivita' -Description 'Solo dalla rete locale, solo su reti private.' `
            -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Private,Domain -RemoteAddress LocalSubnet | Out-Null
        # Un blocco vince su ogni permesso, anche su quello largo che Docker Desktop crea per se.
        New-NetFirewallRule -Name 'synk-telefoni-reti-pubbliche' -DisplayName 'synk: telefoni chiusi sulle reti pubbliche' -Description 'In hotel, bar o fiera i telefoni non entrano.' `
            -Direction Inbound -Action Block -Protocol TCP -LocalPort $Port -Profile Public | Out-Null
    }
    exit 0
} catch { exit 1 }
