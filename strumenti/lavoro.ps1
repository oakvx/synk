param([Parameter(Mandatory=$true)][ValidateSet('prepara','avvia','spegni','controlla','telefoni-apri','telefoni-chiudi','rete')][string]$Nome)
# Un lavoro lungo della guida, in un processo nascosto: la pagina si puo chiudere, il lavoro continua.
# A che punto e lo scrive in runtime/setup-state/lavoro.json; niente password, chiavi o dati di clienti.
. (Join-Path $PSScriptRoot 'common.ps1')
. (Join-Path $PSScriptRoot 'avvio.ps1')
. (Join-Path $PSScriptRoot 'guida-api.ps1')
$passo = ''
function Use-SynkDocker([scriptblock]$Work) {
    Wait-SynkDocker -StartDesktop
    $mutex = Enter-SynkMaintenance
    try { Assert-SynkProjectOwnership; & $Work } finally { Exit-SynkMaintenance $mutex }
}
try {
    Set-SynkJob -Name $Nome -State 'corre'
    $controlli = @()
    $avanti = { param([string]$Step) $script:passo = $Step; Set-SynkJob -Name $script:Nome -State 'corre' -Step $Step }
    switch ($Nome) {
        'prepara' { Start-SynkServices -NoBrowser -Prepare -HealthSeconds 420 -OnStep $avanti | Out-Null; Remove-SynkState 'bozza.json' }
        'avvia' { Start-SynkServices -NoBrowser -HealthSeconds 420 -OnStep $avanti | Out-Null }
        'spegni' { Use-SynkDocker { Invoke-Compose -Arguments @('stop') | Out-Null } }
        'controlla' { & $avanti 'docker'; Wait-SynkDocker -StartDesktop; & $avanti 'controllo'; $controlli = @((Get-SynkOfflineDoctor).checks) }
        'telefoni-apri' { & $avanti 'permesso'; Use-SynkDocker { Enable-SynkPhones } }
        'telefoni-chiudi' { Use-SynkDocker { Disable-SynkPhones } }
        'rete' { Update-SynkPhones }
    }
    Set-SynkJob -Name $Nome -State 'fatto' -Step $passo -Checks $controlli
    exit 0
} catch {
    $checks = @(if ($_.Exception.Data.Contains('checks')) { $_.Exception.Data['checks'] })
    Set-SynkJob -Name $Nome -State 'fermo' -Step $passo -Problem $_.Exception.Message -Checks $checks
    exit 1
}
