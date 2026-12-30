Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
foreach ($name in 'common','configurazione','credenziali','ambiente','avvio','avvio-automatico','guida-api') { . (Join-Path $root ('strumenti/' + $name + '.ps1')) }
$count=0;$script:docker='ready';$script:comforts=New-Object 'System.Collections.Generic.List[string]'
function Check([bool]$Condition,[string]$Message) { if (-not $Condition) { throw $Message }; $script:count++ }
function Get-SynkDockerState { return $script:docker }
function Assert-SynkProjectOwnership { }
function Test-SynkDatabaseVolume { return $false }
function Test-SynkOnline { return $false }
function Enter-SynkMaintenance { return $null }
function Exit-SynkMaintenance($Mutex) { }
function Set-SynkAutostart { param([bool]$Enabled) $script:comforts.Add('automatico ' + $Enabled); Write-Host 'synthetic console text' }
function Set-SynkDesktopIcon { param([bool]$Enabled) throw 'synthetic foreign shortcut' }
$key='a' * 64;$here='127.0.0.1:50123'
function Ask([string]$Method,[string]$Path,$Data=$null,[string]$With=$key,[string]$At=$here,[string]$From='') {
    $body=if ($null -eq $Data) {''} elseif ($Data -is [string]) {$Data} else {$Data | ConvertTo-Json -Depth 8 -Compress}
    $answer=Invoke-SynkGuideRequest -Method $Method -Path $Path -HostName $At -ExpectedHost $here -Key $With -ExpectedKey $key -Origin $From -Body $body
    $text=[Text.Encoding]::UTF8.GetString($answer.Bytes);$parsed=$null
    if ($answer.Type -like 'application/json*') { $parsed=$text | ConvertFrom-Json }
    return [pscustomobject]@{Status=$answer.Status;Type=$answer.Type;Text=$text;Data=$parsed}
}
function Refused([int]$Status,[string]$Code,$Answer,[string]$Message) { Check ($Answer.Status -eq $Status -and $Answer.Data.error -ceq $Code) ($Message + ': ' + $Answer.Status + ' ' + $Answer.Text) }
$temp=Join-Path ([IO.Path]::GetTempPath()) ('synk guida ' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path (Join-Path $temp 'dashboard') | Out-Null
foreach ($name in 'strumenti','assets','package.json','.env.example') { Copy-Item -LiteralPath (Join-Path $root $name) -Destination $temp -Recurse }
Copy-Item -LiteralPath (Join-Path $root 'dashboard/assets') -Destination (Join-Path $temp 'dashboard') -Recurse
$oldRoot=$script:SynkRoot;$script:SynkRoot=$temp;$guide=$null
$accents=[string][char]0xE8 + ' Bella';$private='-----BEGIN ' + 'PRIVATE KEY-----'
$google=@{type='service_account';client_email='synk@prova-1.iam.gserviceaccount.com';private_key=($private + "`nabc`n-----END " + "PRIVATE KEY-----`n")} | ConvertTo-Json -Compress
$public="-----BEGIN PUBLIC KEY-----`nMCowBQ`n-----END PUBLIC KEY-----`n";$licence="LIC=abc`nSIG=def`n"
function New-Form { return @{modo='squadra';attivita=('Officina ' + $accents);persone=@(@{nome='Marta Verdi';email='marta@officina.it'},@{nome='Luca Neri';email='luca@officina.it'})
    servizi=@(@{nome='Tagliando';minuti=45;prezzo='25,50';chi=@(0,1)},@{nome='Gomme';minuti=30;prezzo='';chi=@(1)});orari=@(@{giorno=1;apre='09:00';chiude='18:00';pausaDa='13:00';pausaA='14:00'},@{giorno=6;apre='09:00';chiude='13:00';pausaDa='';pausaA=''})
    calendario='officina@group.calendar.google.com';codice='HW-prova-1';password='cavalloverdeblu'} }
try {
    # Who may talk to the guide.
    Refused 403 'non_da_qui' (Ask 'GET' '/' $null $key 'synk.example:50123') 'Foreign host name'
    Refused 403 'non_da_qui' (Ask 'GET' '/api/stato' $null 'b') 'Wrong key'
    Refused 403 'non_da_qui' (Ask 'GET' '/api/stato' $null $key $here 'http://127.0.0.1:8080') 'Another page'
    foreach ($path in '/.env.example','/strumenti/common.ps1','/dashboard/assets/app.js','/dashboard/view.html','/package.json') { Refused 404 'non_trovato' (Ask 'GET' $path) $path }
    Refused 404 'non_trovato' (Ask 'GET' '/api/password') 'Password must not be readable by address'
    Refused 404 'non_trovato' (Ask 'POST' '/api/niente' @{}) 'Unknown route'
    Refused 400 'richiesta' (Ask 'POST' '/api/docker' '[1]') 'Array body'
    Refused 400 'richiesta' (Ask 'POST' '/api/docker' '') 'Empty body'
    $page=Ask 'GET' '/' $null ''
    Check ($page.Status -eq 200 -and $page.Text -notmatch '\{\{VERSION\}\}' -and $page.Text -match 'content="\d+\.\d+\.\d+') 'Page and version'
    foreach ($match in [regex]::Matches($page.Text,'(?:src|href)="(/[^"]+)"')) { Check ((Ask 'GET' $match.Groups[1].Value $null '').Status -eq 200) ('Missing page file: ' + $match.Groups[1].Value) }
    # First opening.
    $state=(Ask 'GET' '/api/stato' $null $key $here ('http://' + $here)).Data
    Check (-not $state.pronta -and -not $state.importata -and -not $state.password -and $state.calendario -eq '' -and $state.codice -eq '' -and $null -eq $state.lavoro) 'Empty state'
    Check ((Ask 'POST' '/api/docker' @{}).Data.docker -ceq 'ready') 'Docker state'
    # Notes: they never hold the password.
    Refused 400 'richiesta' (Ask 'POST' '/api/bozza' @{bozza='{"password":"cavalloverdeblu"}'}) 'Password in the notes'
    Refused 400 'richiesta' (Ask 'POST' '/api/bozza' @{bozza='not json'}) 'Broken notes'
    $notes='{"attivita":"' + $accents + '"}'
    Check ((Ask 'POST' '/api/bozza' @{bozza=$notes}).Status -eq 200 -and (Ask 'GET' '/api/stato').Data.bozza -ceq $notes) 'Notes with accents'
    # The three files, recognized from what they contain.
    Refused 422 'file_sconosciuto' (Ask 'POST' '/api/file' @{testo='hello'}) 'Unknown file'
    Refused 422 'file_privata' (Ask 'POST' '/api/file' @{testo=$private}) 'Private key'
    Refused 422 'file_google' (Ask 'POST' '/api/file' @{testo='{"type":"user"}'}) 'Wrong Google file'
    Refused 422 'file_licenza' (Ask 'POST' '/api/file' @{testo='LIC=abc'}) 'Half licence'
    Check ((Ask 'POST' '/api/file' @{testo=$licence}).Data.file -ceq 'licenza') 'Licence file'
    Check ((Ask 'POST' '/api/file' @{testo=$public}).Data.file -ceq 'chiave') 'Public key file'
    $answer=Ask 'POST' '/api/file' @{testo=$google}
    Check ($answer.Data.file -ceq 'google' -and $answer.Data.google -ceq 'synk@prova-1.iam.gserviceaccount.com') 'Google file'
    Check ((Ask 'POST' '/api/file' @{testo=$licence.Replace('def','ghi')}).Data.file -ceq 'licenza') 'Replaced licence'
    $aside=@(Get-ChildItem -LiteralPath (Join-Path $temp 'runtime/private-file-backups') -Recurse -Filter 'license.txt')
    Check ($aside.Count -eq 1 -and [IO.File]::ReadAllText($aside[0].FullName) -ceq $licence) 'The old licence must be kept aside'
    Check ([IO.File]::ReadAllText((Join-Path $temp 'secrets/license.txt')) -match 'SIG=ghi') 'New licence not in place'
    $state=Ask 'GET' '/api/stato'
    Check ($state.Data.file.licenza -and $state.Data.file.chiave -and $state.Data.file.google -and -not $state.Data.pronta) 'Files state'
    Check ($state.Text -notmatch 'PRIVATE KEY|SIG=|LIC=') 'The state must not give the files back'
    # What the person writes: every mistake has its own words and its own step.
    $cases=@(
        @('manca_nome','attivita',{ param($f) $f.attivita=' ' }), @('persona_nome','attivita',{ param($f) $f.persone[0].nome='' }), @('persona_email','attivita',{ param($f) $f.persone[1].email='luca' }),
        @('persona_doppia','attivita',{ param($f) $f.persone[1].email='MARTA@officina.it' }), @('manca_squadra','attivita',{ param($f) $f.persone=@() }), @('servizio_nome','servizi',{ param($f) $f.servizi[0].nome='' }),
        @('servizio_doppio','servizi',{ param($f) $f.servizi[1].nome='tagliando' }), @('servizio_minuti','servizi',{ param($f) $f.servizi[0].minuti=0 }), @('servizio_prezzo','servizi',{ param($f) $f.servizi[0].prezzo='1.234,50' }),
        @('servizio_chi','servizi',{ param($f) $f.servizi[0].chi=@(2) }), @('servizio_chi','servizi',{ param($f) $f.servizi[0].chi=@() }), @('manca_servizio','servizi',{ param($f) $f.servizi=@() }), @('orario','orari',{ param($f) $f.orari[0].chiude='08:00' }),
        @('orario','orari',{ param($f) $f.orari[1].giorno=1 }), @('pausa','orari',{ param($f) $f.orari[0].pausaA='19:00' }), @('manca_orario','orari',{ param($f) $f.orari=@() }), @('calendario','google',{ param($f) $f.calendario='Officina' }),
        @('codice','licenza',{ param($f) $f.codice='HWID_ASSOCIATO_ALLA_LICENZA' }), @('password','password',{ param($f) $f.password='corta' }), @('password','password',{ param($f) $f.password='with$dollars1234' }), @('password','password',{ param($f) $f.Remove('password') }))
    foreach ($case in $cases) {
        $form=New-Form; & $case[2] $form
        $answer=Ask 'POST' '/api/configura' $form
        Refused 422 $case[0] $answer ('Mistake not recognized (' + $case[0] + ')')
        Check ($answer.Data.dove -ceq $case[1]) ('Wrong step for ' + $case[0])
    }
    $script:docker='starting';Refused 409 'docker_spento' (Ask 'POST' '/api/configura' (New-Form)) 'Docker off'
    Check (-not (Test-Path -LiteralPath (Join-Path $temp '.env')) -and -not (Test-Path -LiteralPath (Join-Path $temp 'setup/config.json'))) 'A refused form must not leave anything behind'
    Refused 409 'manca_qualcosa' (Ask 'POST' '/api/lavoro' @{nome='prepara'}) 'Job without a configuration'
    $script:docker='ready';$answer=Ask 'POST' '/api/configura' (New-Form)
    Check ($answer.Status -eq 200 -and $answer.Text -notmatch 'cavallo') ('Setup refused: ' + $answer.Text)
    $config=Join-Path $temp 'setup/config.json'
    & node (Join-Path $PSScriptRoot 'validate-salon-fixture.mjs') $config
    Check ($LASTEXITCODE -eq 0) 'The guide must satisfy the production validator'
    $saved=[IO.File]::ReadAllText($config) | ConvertFrom-Json
    Check ($saved.salonName -ceq ('Officina ' + $accents) -and $saved.teamMode -ceq 'squadra' -and $saved.services.Tagliando.price -eq 25.5 -and @($saved.services.Gomme.professionals)[0] -ceq 'luca@officina.it') 'Saved setup'
    Check ((@($saved.closedDays) -join ',') -eq '2,3,4,5,7' -and (@($saved.lunchBreaks.'1') -join ',') -eq '13:00,14:00') 'Saved hours'
    Check ((Get-EnvValue 'DASHBOARD_PASSWORD') -ceq 'cavalloverdeblu' -and (Get-EnvValue 'CALENDAR_ID') -ceq 'officina@group.calendar.google.com' -and (Get-EnvValue 'APP_HWID') -ceq 'HW-prova-1') 'Private values'
    $database=Get-EnvValue 'POSTGRES_PASSWORD';Check ($database -match '^[0-9a-f]{64}$' -and (Get-EnvValue 'ADMIN_TOKEN') -match '^[0-9a-f]{64}$') 'Generated secrets'
    # Changing one's mind before the first start, without writing the password again.
    $form=New-Form;$form.Remove('password');$form.modo='solo';$form.persone=@($form.persone[0]);$form.servizi=@($form.servizi[0]);$form.servizi[0].chi=@(0)
    Check ((Ask 'POST' '/api/configura' $form).Status -eq 200 -and ([IO.File]::ReadAllText($config) | ConvertFrom-Json).teamMode -ceq 'solo') 'Second setup'
    Check ((Get-EnvValue 'DASHBOARD_PASSWORD') -ceq 'cavalloverdeblu' -and (Get-EnvValue 'POSTGRES_PASSWORD') -ceq $database) 'A second setup must not rotate the secrets'
    Check ((Ask 'GET' '/api/stato').Data.pronta) 'Ready state'
    Check ((Ask 'POST' '/api/password' @{}).Data.password -ceq 'cavalloverdeblu') 'Password on request'
    Check ((Ask 'POST' '/api/comodita' @{automatico=$true}).Data.ok -eq $true -and $script:comforts[0] -ceq 'automatico True') 'Autostart choice'
    Refused 409 'icona' (Ask 'POST' '/api/comodita' @{icona=$true}) 'Foreign desktop icon'
    # Background jobs.
    Refused 422 'lavoro_sconosciuto' (Ask 'POST' '/api/lavoro' @{nome='formatta'}) 'Unknown job'
    Set-SynkJob -Name 'prepara' -State 'corre' -Step 'scarico'
    Check ((Ask 'GET' '/api/lavoro').Data.lavoro.stato -ceq 'corre') 'Running job'
    Refused 409 'lavoro_in_corso' (Ask 'POST' '/api/lavoro' @{nome='avvia'}) 'Two jobs at once'
    Refused 409 'lavoro_in_corso' (Ask 'POST' '/api/configura' (New-Form)) 'Setup changed under a running job'
    $file=Get-SynkStatePath 'lavoro.json'
    Write-Utf8File $file ([IO.File]::ReadAllText($file) -replace '"nato":"\d+"','"nato":"20200101000000"')
    $job=(Ask 'GET' '/api/lavoro').Data.lavoro
    Check ($job.stato -ceq 'fermo' -and $job.problema -ceq 'interrotto') 'A job of a process that is gone must not run forever'
    Set-SynkJob -Name 'controlla' -State 'fermo' -Checks $null
    Check (@((Ask 'GET' '/api/lavoro').Data.lavoro.controlli).Count -eq 0) 'No checks'
    Set-SynkJob -Name 'controlla' -State 'fermo' -Step 'controllo' -Checks @([pscustomobject]@{id='license';label='Licenza';status='fail';help='x';extra='y'})
    $job=(Ask 'GET' '/api/lavoro').Data.lavoro
    Check (@($job.controlli).Count -eq 1 -and @($job.controlli)[0].id -ceq 'license' -and $null -eq @($job.controlli)[0].PSObject.Properties['extra']) 'Checks of a job'
    # Once imported, files and setup belong to the dashboard.
    $marker=Join-Path $temp 'runtime/config/.synkris-bootstrap-ok';New-Item -ItemType Directory -Force -Path (Split-Path -Parent $marker) | Out-Null;Write-Utf8File $marker 'imported'
    Refused 409 'gia_installata' (Ask 'POST' '/api/configura' (New-Form)) 'Setup after the import'
    Refused 409 'gia_installata' (Ask 'POST' '/api/file' @{testo=$licence}) 'File after the import'
    # The real thing: hidden process, real port, real background job, clean closing.
    $script:opened=Join-Path $temp 'runtime/setup-state/guida.json'
    function Start-Guide {
        $info=New-Object Diagnostics.ProcessStartInfo
        $info.FileName=@('powershell.exe','pwsh.exe','pwsh' | ForEach-Object { Join-Path $PSHOME $_ } | Where-Object { Test-Path -LiteralPath $_ })[0]
        $info.Arguments='-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $temp 'strumenti/guida.ps1') + '" -SenzaBrowser -Minuti 2'
        $info.UseShellExecute=$false;$info.CreateNoWindow=$true
        return [Diagnostics.Process]::Start($info)
    }
    function Send([string]$Path,[string]$With,$Data=$null) {
        $options=@{Uri=('http://127.0.0.1:' + $script:door.porta + $Path);Headers=@{'X-Synk-Key'=$With};UseBasicParsing=$true;TimeoutSec=20}
        if ($null -ne $Data) { $options.Method='Post';$options.ContentType='application/json';$options.Body=($Data | ConvertTo-Json -Compress) }
        try { return (Invoke-WebRequest @options) } catch { return [pscustomobject]@{StatusCode=[int]$_.Exception.Response.StatusCode;Content='';Headers=@{}} }
    }
    $guide=Start-Guide
    for ($try=0;$try -lt 120 -and -not (Test-Path -LiteralPath $script:opened);$try++) { Start-Sleep -Milliseconds 250 }
    Start-Sleep -Milliseconds 300;$script:door=[IO.File]::ReadAllText($script:opened) | ConvertFrom-Json
    $answer=Send '/' ''
    Check ($answer.StatusCode -eq 200 -and [string]$answer.Headers['Content-Security-Policy'] -match "default-src 'none'" -and [string]$answer.Headers['Cache-Control'] -match 'no-store') 'Real page headers'
    Check ((Send '/api/stato' 'wrong').StatusCode -eq 403) 'Real wrong key'
    $state=(Send '/api/stato' $script:door.chiave).Content | ConvertFrom-Json
    Check ($state.importata -and $state.pronta) 'Real state'
    $again=Start-Guide
    try { Check ($again.WaitForExit(30000) -and $again.ExitCode -eq 0) 'A second double click must reuse the open guide' } finally { $again.Dispose() }
    Check (([IO.File]::ReadAllText($script:opened) | ConvertFrom-Json).porta -eq $script:door.porta) 'The first guide must stay'
    Check ((Send '/api/lavoro' $script:door.chiave @{nome='rete'}).StatusCode -eq 200) 'Real job start'
    for ($try=0;$try -lt 80;$try++) { $job=((Send '/api/lavoro' $script:door.chiave).Content | ConvertFrom-Json).lavoro; if ($job.stato -ne 'corre') { break }; Start-Sleep -Milliseconds 250 }
    Check ($job.nome -ceq 'rete' -and $job.stato -ceq 'fatto') ('Real job: ' + ($job | ConvertTo-Json -Compress))
    Check ((Send '/api/chiudi' $script:door.chiave @{}).StatusCode -eq 200) 'Closing'
    Check ($guide.WaitForExit(15000) -and $guide.ExitCode -eq 0 -and -not (Test-Path -LiteralPath $script:opened)) 'The guide must close and forget its key'
} finally {
    $script:SynkRoot=$oldRoot
    if ($null -ne $guide) { if (-not $guide.HasExited) { $guide.Kill(); $guide.WaitForExit() }; $guide.Dispose() }
    Remove-Item -LiteralPath $temp -Recurse -Force
}
Write-Host ('PASS: ' + $count + ' browser guide checks')
