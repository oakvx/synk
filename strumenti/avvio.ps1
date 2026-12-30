param([switch]$Run, [switch]$NoBrowser, [switch]$Quiet)
# Single startup module: dot-source to use Start-SynkServices, or execute -Run.
# Only the explicit -Run entry point performs Docker and browser operations.
if ($Run) {
    . (Join-Path $PSScriptRoot 'common.ps1')
    . (Join-Path $PSScriptRoot 'preflight.ps1')
}
. (Join-Path $PSScriptRoot 'telefoni.ps1')
# Library: common.ps1 and preflight.ps1 must already be loaded.
# -Prepare scarica e costruisce le immagini prima di partire: serve solo alla prima installazione.
# -OnStep riceve il nome di ogni passo: la guida nel browser lo usa per dire a che punto siamo.
function Start-SynkServices {
    param([switch]$NoBrowser, [ValidateRange(1,600)][int]$HealthSeconds = 240, [switch]$Prepare, [scriptblock]$OnStep = {})
    foreach ($file in @('.env','setup/config.json','secrets/license.txt','secrets/license-public.pem','secrets/google-service-account.json')) {
        if (-not (Test-Path -LiteralPath (Join-Path $script:SynkRoot $file) -PathType Leaf)) { throw 'Prima configurazione incompleta: apri INSTALLA_SYNK. Non avvio servizi con file mancanti.' }
    }
    & $OnStep 'docker'
    Wait-SynkDocker -StartDesktop
    $mutex = $null
    try {
        $mutex = Enter-SynkMaintenance
        Assert-SynkProjectOwnership
        if (Test-Path -LiteralPath (Join-Path $script:SynkRoot 'runtime/config/calendar-reconciliation-required.flag')) { throw 'Ripristino o aggiornamento da riconciliare: avvio automatico bloccato. Richiedi il controllo tecnico Calendar.' }
        Invoke-Compose -Arguments @('config','--quiet') | Out-Null
        if ($Prepare) {
            & $OnStep 'scarico'
            Invoke-Compose -Arguments @('pull','postgres','backup')
            & $OnStep 'preparo'
            Invoke-Compose -Arguments @('build','bootstrap','bot','dashboard')
        }
        & $OnStep 'controllo'
        $report = Get-SynkOfflineDoctor
        if (-not $report.readyForBootstrap) {
            Show-SynkDoctorReport $report
            $problem = New-Object InvalidOperationException('Controlli installazione incompleti: usa INSTALLA_SYNK e la diagnostica. Nessun avvio forzato.')
            $problem.Data['checks'] = @($report.checks)
            throw $problem
        }
        & $OnStep 'accendo'
        Write-Host 'Avvio synk con le immagini gia installate. Nessun aggiornamento o download automatico...'
        Invoke-Compose -Arguments @('up','-d','--no-build','--pull','never')
        Wait-SynkHealth -Seconds $HealthSeconds
        # Alla fine: subito dopo l'accesso a Windows il Wi-Fi spesso non c'e ancora.
        try { Update-SynkPhones } catch { Write-Warning 'Indirizzo per i telefoni non aggiornato: ricontrolla la rete dalla guida.' }
        Write-Host 'Dashboard raggiungibile. Verifica WhatsApp, Calendar e backup in Impostazioni, Primi passi.'
        if (-not $NoBrowser) { Start-Process 'http://127.0.0.1:8080/' }
    } finally { Exit-SynkMaintenance $mutex }
}

if ($Run) {
    try {
        if ($Quiet) { Start-SynkServices -NoBrowser:$NoBrowser 6>$null }
        else { Start-SynkServices -NoBrowser:$NoBrowser }
    } catch {
        Write-Error $_ -ErrorAction Continue
        exit 1
    }
}
