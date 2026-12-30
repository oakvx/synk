# Per-user Startup shortcut only. No service, registry edit, administrator task,
# stored Windows password, or automatic enablement without an explicit choice.
# Gli stessi collegamenti servono per l'icona sul desktop.
function Get-SynkShell { return (Join-Path ([Environment]::GetFolderPath('System')) 'WindowsPowerShell/v1.0/powershell.exe') }
function Read-SynkShortcut([string]$Path) {
    $shell = $null; $shortcut = $null
    try {
        $shell = New-Object -ComObject WScript.Shell; $shortcut = $shell.CreateShortcut($Path)
        return [pscustomobject]@{Target=$shortcut.TargetPath;Arguments=$shortcut.Arguments;WorkingDirectory=$shortcut.WorkingDirectory}
    } finally {
        if ($null -ne $shortcut) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shortcut) }
        if ($null -ne $shell) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell) }
    }
}
function Write-SynkShortcut {
    param([string]$Path, [string]$Arguments, [string]$Description, [string]$Icon = '')
    $shell = $null; $shortcut = $null
    try {
        $shell = New-Object -ComObject WScript.Shell; $shortcut = $shell.CreateShortcut($Path)
        $shortcut.TargetPath = Get-SynkShell; $shortcut.Arguments = $Arguments
        $shortcut.WorkingDirectory = $script:SynkRoot; $shortcut.WindowStyle = 7
        $shortcut.Description = $Description
        if ($Icon) { $shortcut.IconLocation = $Icon }
        $shortcut.Save()
    } finally {
        if ($null -ne $shortcut) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shortcut) }
        if ($null -ne $shell) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell) }
    }
}
function Get-SynkAutostartDefinition {
    param([string]$StartupFolder = [Environment]::GetFolderPath('Startup'))
    if ([string]::IsNullOrWhiteSpace($StartupFolder)) { throw 'Cartella Esecuzione automatica dell''utente non disponibile.' }
    $root = [IO.Path]::GetFullPath($script:SynkRoot).TrimEnd('\','/').ToLowerInvariant()
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $id = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($root)))).Replace('-','').Substring(0,16) } finally { $sha.Dispose() }
    $scriptPath = Join-Path $script:SynkRoot 'strumenti/avvio.ps1'
    return [pscustomobject]@{Path=(Join-Path $StartupFolder ('Synk-' + $id + '.lnk'));Target=(Get-SynkShell);Arguments=('-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $scriptPath + '" -Run -NoBrowser -Quiet');WorkingDirectory=$script:SynkRoot}
}
function Get-SynkAutostartStatus {
    param([string]$StartupFolder = [Environment]::GetFolderPath('Startup'))
    try {
        $definition = Get-SynkAutostartDefinition -StartupFolder $StartupFolder
        if (-not (Test-Path -LiteralPath $definition.Path -PathType Leaf)) { return 'disabled' }
        $shortcut = Read-SynkShortcut $definition.Path
        if ($shortcut.Target -ieq $definition.Target -and $shortcut.WorkingDirectory -ieq $definition.WorkingDirectory) {
            if ($shortcut.Arguments -ceq $definition.Arguments) { return 'enabled' }
            # Recognize only the exact older launchers of this same installation.
            # Never modify shortcuts with user-supplied arguments or other targets.
            $legacy = Join-Path $script:SynkRoot 'strumenti/avvia.ps1'
            foreach ($oldArguments in @(('-NoProfile -STA -ExecutionPolicy Bypass -File "' + $legacy + '" -NoBrowser -Quiet'),$definition.Arguments.Replace(' -WindowStyle Hidden',''))) {
                if ($shortcut.Arguments -ceq $oldArguments) { return 'legacy' }
            }
        }
        return 'modified'
    } catch { return 'unavailable' }
}
function Set-SynkAutostart {
    param([bool]$Enabled, [string]$StartupFolder = [Environment]::GetFolderPath('Startup'))
    $definition = Get-SynkAutostartDefinition -StartupFolder $StartupFolder
    $state = Get-SynkAutostartStatus -StartupFolder $StartupFolder
    if ($state -in @('modified','unavailable')) { throw 'Collegamento non riconosciuto o non leggibile: non lo sovrascrivo o elimino automaticamente.' }
    if (-not $Enabled) {
        if ($state -in @('enabled','legacy')) { Remove-Item -LiteralPath $definition.Path -Force }
        Write-Host 'Rimosso soltanto l''avvio automatico creato da questo strumento per questa installazione.'
        return
    }
    if (-not (Test-Path -LiteralPath (Join-Path $script:SynkRoot 'strumenti/avvio.ps1') -PathType Leaf)) { throw 'File di avvio mancante: ripristina il pacchetto ufficiale.' }
    New-Item -ItemType Directory -Force -Path $StartupFolder | Out-Null
    $others = @(Get-ChildItem -LiteralPath $StartupFolder -Filter 'Synk-*.lnk' | Where-Object { $_.FullName -ine $definition.Path })
    if ($others.Count -gt 0) { throw 'Esiste un altro avvio automatico synk: usa una sola installazione per PC e verifica con il tecnico prima di aggiungerne un''altra.' }
    if ($state -eq 'enabled') { Write-Host 'Avvio automatico gia configurato: nessun duplicato creato.'; return }
    if ($state -eq 'legacy') { Write-Host 'Aggiorno il collegamento della precedente installazione al modulo di avvio unico.' }
    Write-SynkShortcut -Path $definition.Path -Arguments $definition.Arguments -Description 'synk - avvio locale dopo accesso Windows, senza download o browser automatico'
    Write-Host 'Avvio automatico abilitato SOLO dopo l''accesso di questo utente a Windows. Non funziona a PC spento o prima del login.'
}
# L'icona "synk" sul desktop: accende synk se e spento e apre la dashboard, senza finestre nere.
function Get-SynkDesktopIconPath([string]$DesktopFolder = [Environment]::GetFolderPath('DesktopDirectory')) { return (Join-Path $DesktopFolder 'synk.lnk') }
function Test-SynkDesktopIcon {
    param([string]$DesktopFolder = [Environment]::GetFolderPath('DesktopDirectory'))
    $path = Get-SynkDesktopIconPath $DesktopFolder
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $false }
    try { return ((Read-SynkShortcut $path).Arguments -match '[\\/]strumenti[\\/]guida\.ps1" -Accendi$') } catch { return $false }
}
function Set-SynkDesktopIcon {
    param([bool]$Enabled, [string]$DesktopFolder = [Environment]::GetFolderPath('DesktopDirectory'))
    $path = Get-SynkDesktopIconPath $DesktopFolder
    if ((Test-Path -LiteralPath $path) -and -not (Test-SynkDesktopIcon $DesktopFolder)) { throw 'Sul desktop esiste gia un altro collegamento chiamato synk: non lo tocco.' }
    if (-not $Enabled) { if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }; return }
    $arguments = '-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $script:SynkRoot 'strumenti/guida.ps1') + '" -Accendi'
    Write-SynkShortcut -Path $path -Arguments $arguments -Description 'Apre synk' -Icon ((Join-Path $script:SynkRoot 'assets/synk.ico') + ',0')
}
