# Library: requires common.ps1. L'ingresso dei telefoni: una porta in piu sulla rete dell'attivita,
# aperta solo se lo chiedi. Dietro c'e soltanto dashboard/phone.php (deploy/telefoni.conf): dashboard, bot e
# database restano raggiungibili soltanto da questo computer.
$script:SynkPhonesCompose = 'compose.yaml;deploy/compose.telefoni.yaml'

function Test-SynkPhones { return ((Get-EnvValue 'COMPOSE_FILE') -ceq $script:SynkPhonesCompose) }
function Get-SynkPhonesPort {
    $port = 0
    if ([int]::TryParse((Get-EnvValue 'SYNK_PHONES_PORT'),[ref]$port) -and $port -ge 1024 -and $port -le 65535) { return $port }
    return 8787
}
# Solo gli indirizzi delle reti di casa e d'ufficio: mai un indirizzo raggiungibile da Internet.
function Test-SynkHomeAddress([string]$Address) {
    $ip = $null
    if (-not [Net.IPAddress]::TryParse($Address,[ref]$ip) -or $ip.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork) { return $false }
    $part = $ip.GetAddressBytes()
    return ($part[0] -eq 10 -or ($part[0] -eq 172 -and $part[1] -ge 16 -and $part[1] -le 31) -or ($part[0] -eq 192 -and $part[1] -eq 168))
}
function Get-SynkLanAddress {
    # Collegare un socket UDP non manda niente: chiede a Windows da quale indirizzo uscirebbe.
    # Cosi si scartano da sole le reti finte di Docker, WSL e macchine virtuali.
    $socket = New-Object Net.Sockets.Socket([Net.Sockets.AddressFamily]::InterNetwork,[Net.Sockets.SocketType]::Dgram,[Net.Sockets.ProtocolType]::Udp)
    try { $socket.Connect('192.0.2.1',9); $address = $socket.LocalEndPoint.Address.ToString() }
    catch { return '' }
    finally { $socket.Dispose() }
    if (Test-SynkHomeAddress $address) { return $address }
    return ''
}
# Su una rete "pubblica" Windows ferma i telefoni, ed e giusto cosi: qui si riconosce per poterlo dire.
function Test-SynkPublicNetwork([string]$Address) {
    if (-not $Address) { return $false }
    try {
        $index = @(Get-NetIPAddress -IPAddress $Address -ErrorAction Stop)[0].InterfaceIndex
        return ([string]@(Get-NetConnectionProfile -InterfaceIndex $index -ErrorAction Stop)[0].NetworkCategory -eq 'Public')
    } catch { return $false }
}
function Get-SynkPhonesState {
    $address = Get-SynkLanAddress
    return [pscustomobject]@{host=$address;port=(Get-SynkPhonesPort);public=(Test-SynkPublicNetwork $address)}
}
# L'indirizzo del computer puo cambiare: si riscrive a ogni avvio e la dashboard lo legge da qui per fare i QR.
function Update-SynkPhones {
    if (-not (Test-SynkPhones)) { return }
    $folder = Join-Path $script:SynkRoot 'runtime/config'
    New-Item -ItemType Directory -Force -Path $folder | Out-Null
    Write-Utf8File (Join-Path $folder 'telefoni.json') (Get-SynkPhonesState | ConvertTo-Json -Compress)
}
# L'unico momento in cui serve il permesso di amministratore. Se la risposta e No non cambia niente.
function Invoke-SynkFirewall {
    param([int]$Port, [switch]$Remove)
    $shell = Join-Path ([Environment]::GetFolderPath('System')) 'WindowsPowerShell/v1.0/powershell.exe'
    $arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $PSScriptRoot 'firewall.ps1') + '" -Port ' + $Port
    if ($Remove) { $arguments += ' -Togli' }
    try { $process = Start-Process -FilePath $shell -ArgumentList $arguments -Verb RunAs -WindowStyle Hidden -Wait -PassThru }
    catch { return $false }
    return ($process.ExitCode -eq 0)
}
function Find-SynkPhonesPort {
    $busy = @([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | ForEach-Object { $_.Port })
    foreach ($port in 8787..8797) { if ($port -notin $busy) { return $port } }
    throw 'Le porte da 8787 a 8797 sono tutte occupate da altri programmi: chiudine uno e riprova.'
}
function Enable-SynkPhones {
    $port = if (Test-SynkPhones) { Get-SynkPhonesPort } else { Find-SynkPhonesPort }
    if (-not (Invoke-SynkFirewall -Port $port)) { throw 'Permesso di Windows non concesso: ingresso dei telefoni rimasto chiuso.' }
    $before = Get-EnvValue 'COMPOSE_FILE'
    Set-EnvValue 'SYNK_PHONES_PORT' ([string]$port)
    Set-EnvValue 'COMPOSE_FILE' $script:SynkPhonesCompose
    try { Invoke-Compose -Arguments @('up','-d','--no-build','--pull','never','--no-deps','dashboard') | Out-Null }
    catch {
        # Meglio chiuso che a meta: la dashboard deve continuare a funzionare come prima.
        Set-EnvValue 'COMPOSE_FILE' $(if ($before) { $before } else { 'compose.yaml' })
        Invoke-Compose -Arguments @('up','-d','--no-build','--pull','never','--no-deps','dashboard') | Out-Null
        throw
    }
    Update-SynkPhones
}
function Disable-SynkPhones {
    if (-not (Test-SynkPhones)) { return }
    Set-EnvValue 'COMPOSE_FILE' 'compose.yaml'
    Invoke-Compose -Arguments @('up','-d','--no-build','--pull','never','--no-deps','dashboard') | Out-Null
    $file = Join-Path $script:SynkRoot 'runtime/config/telefoni.json'
    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
    # La porta non risponde gia piu: se il permesso per togliere la regola non arriva, resta una regola senza niente dietro.
    if (-not (Invoke-SynkFirewall -Port (Get-SynkPhonesPort) -Remove)) { Write-Warning 'Regola del firewall rimasta: la porta e comunque chiusa.' }
}
