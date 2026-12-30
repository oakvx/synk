param([switch]$Accendi, [switch]$SenzaBrowser, [ValidateRange(1,120)][int]$Minuti = 10)
# La guida di synk nel browser. INSTALLA_SYNK la apre per installare e per i comandi del computer;
# AVVIA_SYNK e l'icona sul desktop la usano con -Accendi: se synk e gia acceso si apre subito la dashboard.
# Ascolta solo su 127.0.0.1 e si chiude da sola quando la pagina non la usa piu.
. (Join-Path $PSScriptRoot 'common.ps1')
. (Join-Path $PSScriptRoot 'configurazione.ps1')
. (Join-Path $PSScriptRoot 'credenziali.ps1')
. (Join-Path $PSScriptRoot 'ambiente.ps1')
. (Join-Path $PSScriptRoot 'avvio.ps1')
. (Join-Path $PSScriptRoot 'avvio-automatico.ps1')
. (Join-Path $PSScriptRoot 'guida-api.ps1')
$script:SynkGuideStop = $false

function Open-SynkPage([string]$Address) { if (-not $SenzaBrowser) { Start-Process $Address } }
# Doppio clic due volte: si riapre la guida che gia lavora, non se ne avvia un'altra.
function Get-SynkOpenGuide {
    $text = Read-SynkState 'guida.json'
    if (-not $text) { return $null }
    try {
        $guide = $text | ConvertFrom-Json -ErrorAction Stop
        if (-not (Get-Process -Id $guide.pid -ErrorAction SilentlyContinue)) { return $null }
        $answer = Invoke-WebRequest -Uri ('http://127.0.0.1:' + $guide.porta + '/api/lavoro') -Headers @{'X-Synk-Key'=$guide.chiave} -UseBasicParsing -TimeoutSec 4
        if ($answer.StatusCode -eq 200) { return $guide }
    } catch { }
    return $null
}
function Get-SynkFreePort {
    $probe = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback,0)
    $probe.Start()
    try { return $probe.LocalEndpoint.Port } finally { $probe.Stop() }
}
function Send-SynkGuideResponse($Response, $Answer) {
    $Response.StatusCode = $Answer.Status; $Response.ContentType = $Answer.Type
    $Response.Headers['Cache-Control'] = 'no-store'
    $Response.Headers['X-Content-Type-Options'] = 'nosniff'
    $Response.Headers['Referrer-Policy'] = 'no-referrer'
    $Response.Headers['Content-Security-Policy'] = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    $Response.ContentLength64 = $Answer.Bytes.Length
    $Response.OutputStream.Write($Answer.Bytes,0,$Answer.Bytes.Length)
}
function Read-SynkGuideBody($Request) {
    if ($Request.HttpMethod -cne 'POST') { return '' }
    if ($Request.ContentType -notmatch '^application/json') { return '' }
    # Il file piu grande e quello di Google, poche migliaia di caratteri.
    $buffer = New-Object byte[] 200001; $length = 0
    while ($length -lt $buffer.Length) {
        $count = $Request.InputStream.Read($buffer,$length,($buffer.Length - $length))
        if ($count -le 0) { break }
        $length += $count
    }
    if ($length -gt 200000) { return '' }
    return [Text.Encoding]::UTF8.GetString($buffer,0,$length)
}
function Start-SynkGuide {
    $key = Get-RandomHex 32
    $listener = $null
    for ($try = 0; $null -eq $listener; $try++) {
        $port = Get-SynkFreePort
        $candidate = New-Object Net.HttpListener
        $candidate.Prefixes.Add('http://127.0.0.1:' + $port + '/')
        try { $candidate.Start(); $listener = $candidate } catch { $candidate.Close(); if ($try -ge 5) { throw } }
    }
    try {
        Write-SynkState 'guida.json' (@{porta=$port;chiave=$key;pid=$PID} | ConvertTo-Json -Compress)
        # La chiave sta dopo il cancelletto: il browser la passa alla pagina, non la manda in rete.
        Open-SynkPage ('http://127.0.0.1:' + $port + '/#k=' + $key + $(if ($Accendi) { '&accendi=1' } else { '' }))
        $last = [DateTime]::UtcNow
        $next = $listener.GetContextAsync()
        while (-not $script:SynkGuideStop) {
            if (-not $next.Wait(1000)) {
                if (([DateTime]::UtcNow - $last).TotalMinutes -lt $Minuti) { continue }
                $job = Get-SynkJob
                if ($null -ne $job -and $job.stato -eq 'corre') { $last = [DateTime]::UtcNow; continue }
                break
            }
            $context = $next.Result
            $next = $listener.GetContextAsync()
            $last = [DateTime]::UtcNow
            try {
                $request = $context.Request
                $answer = Invoke-SynkGuideRequest -Method $request.HttpMethod -Path $request.Url.AbsolutePath -HostName ([string]$request.UserHostName) -ExpectedHost ('127.0.0.1:' + $port) `
                    -Key ([string]$request.Headers['X-Synk-Key']) -ExpectedKey $key -Origin ([string]$request.Headers['Origin']) -Body (Read-SynkGuideBody $request)
                Send-SynkGuideResponse $context.Response $answer
            } catch { }  # pagina chiusa a meta richiesta: la guida resta in piedi
            finally { try { $context.Response.Close() } catch { } }
        }
    } finally {
        $listener.Close()
        Remove-SynkState 'guida.json'
    }
}
function Show-SynkGuideProblem([string]$Message) {
    if ($SenzaBrowser) { Write-Error $Message -ErrorAction Continue; return }
    Add-Type -AssemblyName System.Windows.Forms
    $text = 'La guida di synk non si e aperta.' + "`n`n" + $Message + "`n`n" + 'Riprova con INSTALLA_SYNK. Se succede ancora, apri la cartella di synk, scrivi "INSTALLA_SYNK.bat tecnico" nella barra dell''indirizzo e premi Invio.'
    [void][Windows.Forms.MessageBox]::Show($text,'synk',[Windows.Forms.MessageBoxButtons]::OK,[Windows.Forms.MessageBoxIcon]::Warning)
}
try {
    if ($Accendi -and (Test-SynkOnline)) { Open-SynkPage 'http://127.0.0.1:8080/'; exit 0 }
    $open = Get-SynkOpenGuide
    if ($null -ne $open) { Open-SynkPage ('http://127.0.0.1:' + $open.porta + '/#k=' + $open.chiave + $(if ($Accendi) { '&accendi=1' } else { '' })); exit 0 }
    Start-SynkGuide
    exit 0
} catch {
    Show-SynkGuideProblem $_.Exception.Message
    exit 1
}
