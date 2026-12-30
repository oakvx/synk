# Library: load common, configurazione, credenziali, ambiente, avvio and avvio-automatico first.
# Le risposte della guida nel browser. Niente rete e niente processi mentre si carica questo file.
# Regole: risponde solo a questo computer, solo alla pagina che ha la chiave di questa apertura;
# non restituisce mai licenza, chiavi o token; i lavori lunghi girano a parte (lavoro.ps1).
$script:SynkGuideFiles = @{
    '/' = @('strumenti/guida/index.html','text/html; charset=utf-8')
    '/guida.js' = @('strumenti/guida/guida.js','text/javascript; charset=utf-8')
    '/guida.css' = @('strumenti/guida/guida.css','text/css; charset=utf-8')
    '/dashboard/assets/app.css' = @('dashboard/assets/app.css','text/css; charset=utf-8')
    '/dashboard/assets/base.js' = @('dashboard/assets/base.js','text/javascript; charset=utf-8')
    '/dashboard/assets/island.js' = @('dashboard/assets/island.js','text/javascript; charset=utf-8')
    '/assets/onest.woff2' = @('assets/onest.woff2','font/woff2')
    '/assets/logo.svg' = @('assets/logo.svg','image/svg+xml')
    '/assets/simbolo-su-nero.svg' = @('assets/simbolo-su-nero.svg','image/svg+xml')
}
$script:SynkSetupFiles = @('.env','setup/config.json','secrets/license.txt','secrets/license-public.pem','secrets/google-service-account.json')
$script:SynkJobs = @('prepara','avvia','spegni','controlla','telefoni-apri','telefoni-chiudi','rete')

function Get-SynkField($Object, [string]$Name) {
    if ($null -eq $Object) { return }
    $property = $Object.PSObject.Properties[$Name]
    if ($null -ne $property -and $null -ne $property.Value) { return $property.Value }
}
# Un no detto con un codice: le parole giuste, con gli accenti, le mette la pagina.
function Deny-SynkGuide([int]$Status, [string]$Code, [string]$Where = '') {
    $problem = New-Object InvalidOperationException($Code)
    $problem.Data['status'] = $Status; $problem.Data['where'] = $Where
    throw $problem
}
function Test-SynkSetupFile([string]$Name) { return (Test-Path -LiteralPath (Join-Path $script:SynkRoot $Name) -PathType Leaf) }
function Test-SynkImported { return (Test-SynkSetupFile 'runtime/config/.synkris-bootstrap-ok') }

# ---- appunti della guida, nella cartella privata runtime/setup-state ----
function Get-SynkStatePath([string]$Name) { return (Join-Path $script:SynkRoot ('runtime/setup-state/' + $Name)) }
function Write-SynkState([string]$Name, [string]$Text) {
    $path = Get-SynkStatePath $Name; $folder = Split-Path -Parent $path
    if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Force -Path $folder | Out-Null; Protect-LocalPath $folder -Directory }
    # Guida e lavoro in sottofondo usano lo stesso file: se l'altro lo sta leggendo si riprova.
    for ($try = 0; ; $try++) {
        try { Write-Utf8File $path $Text; return } catch [IO.IOException] { if ($try -ge 40) { throw }; Start-Sleep -Milliseconds 50 }
    }
}
function Read-SynkState([string]$Name) {
    $path = Get-SynkStatePath $Name
    for ($try = 0; $try -lt 10; $try++) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return }
        try { $text = [IO.File]::ReadAllText($path); if ($text) { return $text } } catch [IO.IOException] { }
        Start-Sleep -Milliseconds 50
    }
}
function Remove-SynkState([string]$Name) { $path = Get-SynkStatePath $Name; if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force } }

# ---- lavori in sottofondo: uno alla volta, la pagina guarda a che punto sono ----
# Un numero di processo prima o poi si riusa: insieme all'ora di partenza e unico.
function Get-SynkBirth($Process) { try { return $Process.StartTime.ToUniversalTime().ToString('yyyyMMddHHmmss') } catch { return '' } }
function Set-SynkJob {
    param([string]$Name, [string]$State, [string]$Step = '', [string]$Problem = '', [object[]]$Checks = @(), $Process = (Get-Process -Id $PID))
    $short = @($Checks | Where-Object { $null -ne $_ } | ForEach-Object { [ordered]@{id=[string]$_.id;label=[string]$_.label;status=[string]$_.status;help=[string]$_.help} })
    Write-SynkState 'lavoro.json' ([ordered]@{nome=$Name;stato=$State;passo=$Step;problema=$Problem;controlli=$short;pid=$Process.Id;nato=(Get-SynkBirth $Process)} | ConvertTo-Json -Depth 5 -Compress)
}
function Get-SynkJob {
    $text = Read-SynkState 'lavoro.json'
    if (-not $text) { return $null }
    try { $job = $text | ConvertFrom-Json -ErrorAction Stop } catch { return $null }
    if ((Get-SynkField $job 'nome') -notin $script:SynkJobs) { return $null }
    # Computer spento a meta, o processo chiuso a mano: non resta "in corso" per sempre.
    if ($job.stato -eq 'corre') {
        $process = Get-Process -Id $job.pid -ErrorAction SilentlyContinue
        if ($null -eq $process -or (Get-SynkBirth $process) -cne $job.nato) { $job.stato = 'fermo'; $job.problema = 'interrotto' }
    }
    return $job
}
function Start-SynkJob([string]$Name) {
    if ($Name -notin $script:SynkJobs) { Deny-SynkGuide 422 'lavoro_sconosciuto' }
    $current = Get-SynkJob
    if ($null -ne $current -and $current.stato -eq 'corre') { Deny-SynkGuide 409 'lavoro_in_corso' }
    foreach ($file in $script:SynkSetupFiles) { if (-not (Test-SynkSetupFile $file)) { Deny-SynkGuide 409 'manca_qualcosa' $file } }
    $info = New-Object Diagnostics.ProcessStartInfo
    # Lo stesso PowerShell che sta girando adesso.
    $info.FileName = @('powershell.exe','pwsh.exe','pwsh' | ForEach-Object { Join-Path $PSHOME $_ } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })[0]
    $info.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $script:SynkRoot 'strumenti/lavoro.ps1') + '" -Nome ' + $Name
    $info.WorkingDirectory = $script:SynkRoot; $info.UseShellExecute = $false; $info.CreateNoWindow = $true
    $process = [Diagnostics.Process]::Start($info)
    try { Set-SynkJob -Name $Name -State 'corre' -Process $process } finally { $process.Dispose() }
}

# ---- cosa c'e gia ----
function Test-SynkOnline {
    # Prima solo la porta: su Windows una richiesta a una porta chiusa si ferma due secondi.
    $client = New-Object Net.Sockets.TcpClient
    try {
        $wait = $client.BeginConnect('127.0.0.1',8080,$null,$null)
        if (-not $wait.AsyncWaitHandle.WaitOne(400) -or -not $client.Connected) { return $false }
    } catch { return $false } finally { $client.Close() }
    try { $page = Invoke-WebRequest -Uri 'http://127.0.0.1:8080/' -UseBasicParsing -TimeoutSec 5 -MaximumRedirection 0; return ($page.StatusCode -eq 200) } catch { return $false }
}
function Get-SynkVersion {
    try { return [string](([IO.File]::ReadAllText((Join-Path $script:SynkRoot 'package.json')) | ConvertFrom-Json).version) } catch { return '' }
}
function Get-SynkGoogleAddress {
    if (-not (Test-SynkSetupFile 'secrets/google-service-account.json')) { return '' }
    try { return [string](([IO.File]::ReadAllText((Join-Path $script:SynkRoot 'secrets/google-service-account.json')) | ConvertFrom-Json).client_email) } catch { return '' }
}
function Get-SynkGuideState {
    $calendar = Get-EnvValue 'CALENDAR_ID'; $code = Get-EnvValue 'APP_HWID'; $password = Get-EnvValue 'DASHBOARD_PASSWORD'
    $phones = Test-SynkPhones; $network = if ($phones) { Get-SynkPhonesState } else { $null }
    $icon = $false; $automatic = 'unavailable'
    if ($env:OS -eq 'Windows_NT') { $icon = Test-SynkDesktopIcon; $automatic = Get-SynkAutostartStatus }
    return [ordered]@{
        versione = Get-SynkVersion
        pronta = (@($script:SynkSetupFiles | Where-Object { -not (Test-SynkSetupFile $_) }).Count -eq 0)
        importata = Test-SynkImported
        sospesa = Test-SynkSetupFile 'runtime/config/calendar-reconciliation-required.flag'
        acceso = Test-SynkOnline
        file = [ordered]@{licenza=(Test-SynkSetupFile 'secrets/license.txt');chiave=(Test-SynkSetupFile 'secrets/license-public.pem');google=(Test-SynkSetupFile 'secrets/google-service-account.json')}
        google = Get-SynkGoogleAddress
        calendario = $(if ($calendar -match '^calendario-del-salone@') { '' } else { $calendar })
        codice = $(if ($code -match '^HWID_ASSOCIATO') { '' } else { $code })
        password = ($password.Length -ge 12 -and $password -notmatch '^SOSTITUISCI')
        telefoni = [ordered]@{aperti=$phones;indirizzo=$(if ($network -and $network.host) { $network.host + ':' + $network.port } else { '' });pubblica=[bool]($network -and $network.public)}
        automatico = ($automatic -in @('enabled','legacy'))
        icona = $icon
        bozza = [string](Read-SynkState 'bozza.json')
        lavoro = Get-SynkJob
    }
}

# ---- quello che la persona scrive nella guida ----
function New-SynkGuideConfiguration($Form) {
    $line = '^[^\x00-\x1f\x7f]{1,120}$'; $clock = '^(?:[01]\d|2[0-3]):[0-5]\d$'
    $place = ([string](Get-SynkField $Form 'attivita')).Trim()
    if ($place -notmatch '^[^\x00-\x1f\x7f]{1,80}$') { Deny-SynkGuide 422 'manca_nome' 'attivita' }
    $people = [ordered]@{}; $emails = New-Object 'System.Collections.Generic.List[string]'
    foreach ($person in @(Get-SynkField $Form 'persone')) {
        $name = ([string](Get-SynkField $person 'nome')).Trim(); $email = ([string](Get-SynkField $person 'email')).Trim()
        if ($name -notmatch $line) { Deny-SynkGuide 422 'persona_nome' 'attivita' }
        if ($email -notmatch '^(?=.{1,254}$)[^\s@]+@[^\s@]+\.[^\s@]+$' -or $email -match '@(?:example\.(?:com|org|net)|invalid|test)$') { Deny-SynkGuide 422 'persona_email' 'attivita' }
        if (@($emails | Where-Object { $_ -ieq $email }).Count -gt 0) { Deny-SynkGuide 422 'persona_doppia' 'attivita' }
        $people[$email] = @{name=$name}; $emails.Add($email)
    }
    if ($emails.Count -lt 1 -or $emails.Count -gt 100) { Deny-SynkGuide 422 'manca_squadra' 'attivita' }
    $services = [ordered]@{}
    foreach ($service in @(Get-SynkField $Form 'servizi')) {
        $name = ([string](Get-SynkField $service 'nome')).Trim(); $minutes = 0; $price = [decimal]0
        if ($name -notmatch $line -or $name -in @('__proto__','prototype','constructor')) { Deny-SynkGuide 422 'servizio_nome' 'servizi' }
        if ($services.Contains($name)) { Deny-SynkGuide 422 'servizio_doppio' 'servizi' }
        if (-not [int]::TryParse([string](Get-SynkField $service 'minuti'),[ref]$minutes) -or $minutes -lt 1 -or $minutes -gt 960) { Deny-SynkGuide 422 'servizio_minuti' 'servizi' }
        $money = ([string](Get-SynkField $service 'prezzo')).Trim().Replace(',','.')
        if (-not $money) { $money = '0' }
        if (-not [decimal]::TryParse($money,[Globalization.NumberStyles]::AllowDecimalPoint,[Globalization.CultureInfo]::InvariantCulture,[ref]$price) -or $price -gt 9999999 -or [decimal]::Round($price,2) -ne $price) { Deny-SynkGuide 422 'servizio_prezzo' 'servizi' }
        $who = New-Object 'System.Collections.Generic.List[string]'
        foreach ($index in @(Get-SynkField $service 'chi')) {
            $number = -1
            if (-not [int]::TryParse([string]$index,[ref]$number) -or $number -lt 0 -or $number -ge $emails.Count) { Deny-SynkGuide 422 'servizio_chi' 'servizi' }
            if (-not $who.Contains($emails[$number])) { $who.Add($emails[$number]) }
        }
        if ($who.Count -eq 0) { Deny-SynkGuide 422 'servizio_chi' 'servizi' }
        $services[$name] = @{durationMin=$minutes;price=$price;professionals=$who.ToArray();synonyms=@()}
    }
    if ($services.Count -lt 1 -or $services.Count -gt 500) { Deny-SynkGuide 422 'manca_servizio' 'servizi' }
    $hours = [ordered]@{}; $breaks = [ordered]@{}
    foreach ($day in @(Get-SynkField $Form 'orari')) {
        $key = [string](Get-SynkField $day 'giorno'); $open = [string](Get-SynkField $day 'apre'); $close = [string](Get-SynkField $day 'chiude')
        if ($key -notmatch '^[1-7]$' -or $hours.Contains($key) -or $open -notmatch $clock -or $close -notmatch $clock -or $close -le $open) { Deny-SynkGuide 422 'orario' 'orari' }
        $hours[$key] = @($open,$close)
        $from = [string](Get-SynkField $day 'pausaDa'); $to = [string](Get-SynkField $day 'pausaA')
        if (-not $from -and -not $to) { continue }
        if ($from -notmatch $clock -or $to -notmatch $clock -or $to -le $from -or $from -lt $open -or $to -gt $close) { Deny-SynkGuide 422 'pausa' 'orari' }
        $breaks[$key] = @($from,$to)
    }
    if ($hours.Count -lt 1) { Deny-SynkGuide 422 'manca_orario' 'orari' }
    $closed = @(1..7 | Where-Object { -not $hours.Contains([string]$_) })
    $mode = if ([string](Get-SynkField $Form 'modo') -eq 'solo' -and $emails.Count -eq 1) { 'solo' } else { 'squadra' }
    return [ordered]@{salonName=$place;teamMode=$mode;professionals=$people;services=$services;businessHours=$hours;closedDays=$closed;lunchBreaks=$breaks;unavailability=@{}}
}
function Save-SynkGuideSetup($Form) {
    if (Test-SynkImported) { Deny-SynkGuide 409 'gia_installata' }
    $current = Get-SynkJob
    if ($null -ne $current -and $current.stato -eq 'corre') { Deny-SynkGuide 409 'lavoro_in_corso' }
    $config = New-SynkGuideConfiguration $Form
    $calendar = ([string](Get-SynkField $Form 'calendario')).Trim(); $code = ([string](Get-SynkField $Form 'codice')).Trim(); $password = [string](Get-SynkField $Form 'password')
    if ($calendar -notmatch '^(?!calendario-del-salone@)(?=.{1,254}$)[^\s@$#"'']+@[^\s@$#"'']+\.[^\s@$#"'']+$') { Deny-SynkGuide 422 'calendario' 'google' }
    if ($code -notmatch '^(?!HWID_ASSOCIATO)[A-Za-z0-9_-]{3,160}$') { Deny-SynkGuide 422 'codice' 'licenza' }
    # Solo caratteri che .env e Compose leggono uguali: niente spazi, accenti, virgolette, $ e #.
    if ($password -or (Get-EnvValue 'DASHBOARD_PASSWORD') -notmatch '^(?!SOSTITUISCI).{12,}$') {
        if ($password -notmatch '^[\x21-\x7e]{12,128}$' -or $password -match '[$#"''\\]') { Deny-SynkGuide 422 'password' 'password' }
    }
    # Serve Docker acceso: se c'e gia un database, la sua password non si puo reinventare.
    if ((Get-SynkDockerState) -ne 'ready') { Deny-SynkGuide 409 'docker_spento' 'docker' }
    $mutex = Enter-SynkMaintenance
    try {
        Assert-SynkProjectOwnership
        Initialize-SynkFolders
        $database = Test-SynkDatabaseVolume
        Save-SynkSalonConfiguration $config
        Initialize-SynkEnvironment -DatabaseExists:$database -Calendar $calendar -Hwid $code -Password $password | Out-Null
    } finally { Exit-SynkMaintenance $mutex }
}
# I tre file si riconoscono dal contenuto: si possono trascinare tutti insieme, con qualunque nome.
function Save-SynkGuideFile([string]$Text) {
    if (Test-SynkImported) { Deny-SynkGuide 409 'gia_installata' }
    $Text = $Text.TrimStart([char]0xFEFF)
    if ($Text.Length -lt 1 -or $Text.Length -gt 65536) { Deny-SynkGuide 422 'file_sconosciuto' }
    if ($Text -match '^\s*\{') { $name = 'google-service-account.json'; $kind = 'google' }
    elseif ($Text -match 'PRIVATE KEY-----') { Deny-SynkGuide 422 'file_privata' }
    elseif ($Text -match '-----BEGIN PUBLIC KEY-----') { $name = 'license-public.pem'; $kind = 'chiave' }
    elseif ($Text -match '(?m)^\s*(?:LIC|SIG)\s*[:=]') { $name = 'license.txt'; $kind = 'licenza' }
    else { Deny-SynkGuide 422 'file_sconosciuto' }
    try { Assert-SynkCredentialText -Name $name -Text $Text } catch { Deny-SynkGuide 422 ('file_' + $kind) }
    $destination = Join-Path $script:SynkRoot ('secrets/' + $name)
    if (Test-Path -LiteralPath $destination -PathType Leaf) {
        if ([IO.File]::ReadAllText($destination) -ceq $Text) { return $kind }
        # Prima dell'installazione un file sbagliato si cambia trascinando quello giusto. Il vecchio resta da parte.
        $folder = Join-Path $script:SynkRoot ('runtime/private-file-backups/' + [Guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Force -Path $folder | Out-Null; Protect-LocalPath $folder -Directory
        $staging = Join-Path $script:SynkRoot ('secrets/.credential-pending-' + [Guid]::NewGuid().ToString('N'))
        try { Write-SynkPrivateFile $staging $Text; [IO.File]::Replace($staging,$destination,(Join-Path $folder $name)) }
        finally { if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Force } }
        Protect-LocalPath $destination
    } else { Write-SynkPrivateFile $destination $Text }
    return $kind
}
function Save-SynkGuideDraft([string]$Text) {
    if ($Text.Length -gt 65536) { Deny-SynkGuide 413 'troppo_lungo' }
    try { $draft = $Text | ConvertFrom-Json -ErrorAction Stop } catch { Deny-SynkGuide 400 'richiesta' }
    if ($null -ne (Get-SynkField $draft 'password')) { Deny-SynkGuide 400 'richiesta' }
    Write-SynkState 'bozza.json' $Text
}

# ---- le richieste ----
$script:SynkGuideRoutes = @{
    'GET /api/stato' = { param($Data) Get-SynkGuideState }
    'GET /api/lavoro' = { param($Data) @{lavoro=(Get-SynkJob)} }
    'POST /api/docker' = { param($Data)
        if ((Get-SynkField $Data 'apri') -eq $true -and -not (Start-SynkDockerDesktop)) { Deny-SynkGuide 409 'docker_assente' }
        @{docker=(Get-SynkDockerState)}
    }
    'POST /api/bozza' = { param($Data) Save-SynkGuideDraft ([string](Get-SynkField $Data 'bozza')); @{ok=$true} }
    'POST /api/file' = { param($Data) $kind = Save-SynkGuideFile ([string](Get-SynkField $Data 'testo')); @{file=$kind;google=(Get-SynkGoogleAddress)} }
    'POST /api/configura' = { param($Data) Save-SynkGuideSetup $Data; @{ok=$true} }
    'POST /api/lavoro' = { param($Data) Start-SynkJob ([string](Get-SynkField $Data 'nome')); @{lavoro=(Get-SynkJob)} }
    'POST /api/comodita' = { param($Data)
        $automatic = Get-SynkField $Data 'automatico'; $icon = Get-SynkField $Data 'icona'
        if ($automatic -is [bool]) { try { Set-SynkAutostart -Enabled $automatic } catch { Deny-SynkGuide 409 'automatico' } }
        if ($icon -is [bool]) { try { Set-SynkDesktopIcon -Enabled $icon } catch { Deny-SynkGuide 409 'icona' } }
        @{ok=$true}
    }
    'POST /api/password' = { param($Data)
        $password = Get-EnvValue 'DASHBOARD_PASSWORD'
        if ($password.Length -lt 12 -or $password -match '^SOSTITUISCI') { Deny-SynkGuide 409 'manca_qualcosa' '.env' }
        @{password=$password}
    }
    'POST /api/chiudi' = { param($Data) $script:SynkGuideStop = $true; @{ok=$true} }
}
function New-SynkGuideResponse([int]$Status, $Data) {
    return [pscustomobject]@{Status=$Status;Type='application/json; charset=utf-8';Bytes=([Text.Encoding]::UTF8.GetBytes(($Data | ConvertTo-Json -Depth 8 -Compress)))}
}
function Invoke-SynkGuideRequest {
    param([string]$Method, [string]$Path, [string]$HostName, [string]$ExpectedHost, [string]$Key = '', [string]$ExpectedKey, [string]$Origin = '', [string]$Body = '')
    # Il nome deve essere proprio 127.0.0.1 con la nostra porta: un sito non puo farsi passare per noi.
    if ($HostName -cne $ExpectedHost) { return (New-SynkGuideResponse 403 @{error='non_da_qui'}) }
    if ($Method -ceq 'GET' -and $script:SynkGuideFiles.ContainsKey($Path)) {
        $file = $script:SynkGuideFiles[$Path]
        $bytes = [IO.File]::ReadAllBytes((Join-Path $script:SynkRoot $file[0]))
        if ($Path -eq '/') { $bytes = [Text.Encoding]::UTF8.GetBytes([Text.Encoding]::UTF8.GetString($bytes).Replace('{{VERSION}}',(Get-SynkVersion))) }
        return [pscustomobject]@{Status=200;Type=$file[1];Bytes=$bytes}
    }
    if (-not $Path.StartsWith('/api/',[StringComparison]::Ordinal)) { return (New-SynkGuideResponse 404 @{error='non_trovato'}) }
    if ($ExpectedKey.Length -lt 32 -or $Key -cne $ExpectedKey -or ($Origin -and $Origin -cne ('http://' + $ExpectedHost))) { return (New-SynkGuideResponse 403 @{error='non_da_qui'}) }
    $route = $script:SynkGuideRoutes[($Method + ' ' + $Path)]
    if ($null -eq $route) { return (New-SynkGuideResponse 404 @{error='non_trovato'}) }
    try {
        $data = $null
        if ($Method -ceq 'POST') {
            try { $data = $Body | ConvertFrom-Json -ErrorAction Stop } catch { Deny-SynkGuide 400 'richiesta' }
            if ($data -isnot [Management.Automation.PSCustomObject]) { Deny-SynkGuide 400 'richiesta' }
        }
        # Quello che i vecchi strumenti scrivono a schermo qui non serve: conta solo l'ultima risposta.
        $answer = @(& $route $data 3>$null 6>$null)[-1]
        return (New-SynkGuideResponse 200 $answer)
    } catch {
        $problem = $_.Exception
        if ($problem.Data.Contains('status')) { return (New-SynkGuideResponse ([int]$problem.Data['status']) @{error=$problem.Message;dove=[string]$problem.Data['where']}) }
        return (New-SynkGuideResponse 500 @{error='fermo';dettaglio=$problem.Message})
    }
}
