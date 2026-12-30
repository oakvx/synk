Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
. (Join-Path $root 'strumenti/common.ps1')
. (Join-Path $root 'strumenti/telefoni.ps1')
$count=0;$script:calls=New-Object 'System.Collections.Generic.List[string]';$script:permission=$true;$script:composeFails=0
function Check([bool]$Condition,[string]$Message) { if (-not $Condition) { throw $Message }; $script:count++ }
function Invoke-SynkFirewall { param([int]$Port, [switch]$Remove) $script:calls.Add($(if ($Remove) {'close '} else {'open '}) + $Port); return $script:permission }
function Invoke-Compose { param([string[]]$Arguments) $script:calls.Add((Get-EnvValue 'COMPOSE_FILE') + ' ' + ($Arguments -join ' ')); if ($script:composeFails -gt 0) { $script:composeFails--; throw 'synthetic compose failure' } }
function Get-SynkLanAddress { return '192.168.1.20' }
function Test-SynkPublicNetwork([string]$Address) { return $false }
$temp=Join-Path ([IO.Path]::GetTempPath()) ('synk phones ' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
$oldRoot=$script:SynkRoot;$script:SynkRoot=$temp
try {
    foreach ($address in @('10.0.0.4','172.16.3.1','172.31.255.9','192.168.178.40')) { Check (Test-SynkHomeAddress $address) ('Private address refused: ' + $address) }
    foreach ($address in @('8.8.8.8','172.15.0.1','172.32.0.1','169.254.10.2','127.0.0.1','100.64.0.1','fe80::1','','office')) { Check (-not (Test-SynkHomeAddress $address)) ('Address accepted: ' + $address) }
    $env=Join-Path $temp '.env';Copy-Item -LiteralPath (Join-Path $root '.env.example') -Destination $env
    $state=Join-Path $temp 'runtime/config/telefoni.json'
    Check (-not (Test-SynkPhones)) 'The phones entrance must be closed by default'
    Update-SynkPhones
    Check (-not (Test-Path -LiteralPath $state)) 'Closed entrance must not publish an address'
    # Windows says no: nothing changes.
    $script:permission=$false;$failed=$false;try{Enable-SynkPhones}catch{$failed=$true}
    Check ($failed -and -not (Test-SynkPhones) -and $script:calls.Count -eq 1) 'A denied permission must leave everything closed'
    # Docker fails: back to the closed entrance, with the dashboard running as before.
    $script:permission=$true;$script:composeFails=1;$script:calls.Clear();$failed=$false;try{Enable-SynkPhones}catch{$failed=$true}
    Check ($failed -and -not (Test-SynkPhones)) 'A failed start must go back to closed'
    Check ($script:calls[$script:calls.Count-1] -ceq 'compose.yaml up -d --no-build --pull never --no-deps dashboard') 'The dashboard must be started again as before'
    $script:calls.Clear();Enable-SynkPhones
    Check (Test-SynkPhones) 'Entrance not opened'
    $port=Get-SynkPhonesPort
    Check ($port -ge 8787 -and $port -le 8797) 'Unexpected port'
    Check ($script:calls[0] -ceq ('open ' + $port)) 'Permission must come before opening'
    Check ($script:calls[1] -ceq 'compose.yaml;deploy/compose.telefoni.yaml up -d --no-build --pull never --no-deps dashboard') 'Only the dashboard is restarted, without downloads'
    $saved=[IO.File]::ReadAllText($state) | ConvertFrom-Json
    Check ($saved.host -ceq '192.168.1.20' -and $saved.port -eq $port -and $saved.public -eq $false) 'Address file'
    Check ([IO.File]::ReadAllBytes($state)[0] -eq 123) 'Address file must not have a BOM: PHP reads it'
    Enable-SynkPhones
    Check ((Get-SynkPhonesPort) -eq $port) 'An open entrance must keep its port: the phones have it saved'
    $script:calls.Clear();$script:permission=$false;Disable-SynkPhones 3>$null
    Check (-not (Test-SynkPhones) -and -not (Test-Path -LiteralPath $state)) 'Entrance not closed'
    Check ($script:calls[0] -ceq 'compose.yaml up -d --no-build --pull never --no-deps dashboard') 'The port must close before the firewall rule goes'
    $busy=New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback,8787)
    try { $busy.Start(); Check ((Find-SynkPhonesPort) -ne 8787) 'Busy port chosen' } catch [Net.Sockets.SocketException] { Check ((Find-SynkPhonesPort) -ne 8787) 'Busy port chosen' } finally { $busy.Stop() }
} finally { $script:SynkRoot=$oldRoot;Remove-Item -LiteralPath $temp -Recurse -Force }
# The real rules, only on the disposable CI machine, which runs as administrator.
if ($env:GITHUB_ACTIONS -eq 'true' -and $env:OS -eq 'Windows_NT') {
    $shell=Join-Path ([Environment]::GetFolderPath('System')) 'WindowsPowerShell/v1.0/powershell.exe';$file=Join-Path $root 'strumenti/firewall.ps1'
    try {
        foreach ($port in 8790,8791) {
            & $shell -NoProfile -ExecutionPolicy Bypass -File $file -Port $port
            Check ($LASTEXITCODE -eq 0) 'Firewall rules not created'
        }
        $rules=@(Get-NetFirewallRule -Name 'synk-telefoni*')
        Check ($rules.Count -eq 2) 'Running twice must replace the rules, not add more'
        $allow=Get-NetFirewallRule -Name 'synk-telefoni';$block=Get-NetFirewallRule -Name 'synk-telefoni-reti-pubbliche'
        Check ([string]$allow.Action -eq 'Allow' -and [string]$allow.Direction -eq 'Inbound' -and [string]$allow.Profile -match 'Private' -and [string]$allow.Profile -notmatch 'Public|Any') 'Phones must enter only on private networks'
        Check ([string]($allow | Get-NetFirewallAddressFilter).RemoteAddress -match '^LocalSubnet') 'Phones must enter only from the local network'
        Check ([string]($allow | Get-NetFirewallPortFilter).LocalPort -eq '8791') 'Allowed port'
        Check ([string]$block.Action -eq 'Block' -and [string]$block.Profile -eq 'Public') 'Public networks must be blocked'
        & $shell -NoProfile -ExecutionPolicy Bypass -File $file -Port 8791 -Togli
        Check ($LASTEXITCODE -eq 0 -and @(Get-NetFirewallRule -Name 'synk-telefoni*' -ErrorAction SilentlyContinue).Count -eq 0) 'Rules left behind'
    } finally { Get-NetFirewallRule -Name 'synk-telefoni*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule }
}
Write-Host ('PASS: ' + $count + ' phones entrance checks')
