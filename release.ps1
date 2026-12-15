#Requires -Version 5.1
<#
.SYNOPSIS
    Builds everything a new user's PC needs into one downloadable zip, and with -Publish puts it on GitHub Releases
    (M.ORCH-T1547, M.ORCH-T1548).

.DESCRIPTION
    A fresh PC can't build MindAttic from source (the MindAttic.* packages live only in this PC's C:\LocalNuGet), so the zip
    carries built apps:

      MindAttic.Orchestrator\   the engine (M.ORCH-T4972): the headless MindAttic.Orchestrator.Daemon.exe (it installs itself),
                                Cli\ (orchestrator.exe with its sidebar.exe alias), TermHost\ and Gateway\ each in its
                                <version>-<yyyyMMddHHmmss>\ folder, published from this checkout as run.ps1 publishes them, the
                                self-contained UiHost\, and ChatHost's exe in ChatHost\ (M.ORCH-T3713)
      MindAttic.SideBar\Electron\  SideBar's packaged Electron app, the UI, where run.ps1 puts it (M.ORCH-T4950)
      Tickets\                  the installed tickets tool (dotnet tool store), run through a tickets.cmd shim
      install.ps1, Install.cmd  put each where the apps look for it and open the dashboard, whose Welcome window does the rest

    Never packed: run.bat and repo.path (this machine's paths), *.stale-* and *.pdb.

.PARAMETER Tag
    The release's tag. Default: release-<yyyyMMdd-HHmm> (the apps' own versions stay whole-number, HOUSE-LAW-1).

.PARAMETER Publish
    Also create the GitHub release (gh release create) with the zip attached. Without it, only the zip is made.
#>
param(
    [string]$Tag = ('release-' + (Get-Date -Format 'yyyyMMdd-HHmm')),
    [switch]$Publish
)
$ErrorActionPreference = 'Stop'
# The machine's own OS, CPU and exe suffix (M.ORCH-T4748); Windows PowerShell 5.1 has no $IsWindows. As run.ps1 (M.ORCH-T3973).
$onWindows = [Environment]::OSVersion.Platform -eq 'Win32NT'
$osName = if ($onWindows) { 'win' } elseif ((Test-Path -LiteralPath '/System/Library') -and -not (Test-Path -LiteralPath '/proc/version')) { 'osx' } else { 'linux' }
$cpuName = switch ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()) { 'Arm64' { 'arm64' } default { 'x64' } }
$rid = if ($onWindows) { 'win-x64' } else { "$osName-$cpuName" }
$exeSuffix = if ($onWindows) { '.exe' } else { '' }
# A path written with Windows separators, turned to this OS's (M.ORCH-T4759); on Windows it is returned unchanged.
function ConvertTo-OsPath([string]$Path) { if ($onWindows) { $Path } else { $Path.Replace('\', [IO.Path]::DirectorySeparatorChar) } }
$tarExe = if ($onWindows) { Join-Path $env:SystemRoot 'System32\tar.exe' } else { 'tar' }

$out = Join-Path $PSScriptRoot (ConvertTo-OsPath 'artifacts\release')
$stage = Join-Path $out 'stage'
# Only what's on origin/main ships, never this checkout's uncommitted work: an export of it (git archive), not a worktree.
$source = Join-Path $out 'source'
if (Test-Path $source) { Remove-Item -Recurse -Force $source }
New-Item -ItemType Directory -Force $source | Out-Null
git -C $PSScriptRoot fetch --quiet origin main
if ($LASTEXITCODE -ne 0) { throw 'git fetch failed.' }
$commit = (git -C $PSScriptRoot rev-parse origin/main).Trim()
$tarball = Join-Path $out 'source.tar'
git -C $PSScriptRoot archive --format=tar --output $tarball origin/main
if ($LASTEXITCODE -ne 0) { throw 'git archive failed.' }
& $tarExe -xf $tarball -C $source
if ($LASTEXITCODE -ne 0) { throw 'Extracting the source failed.' }
Remove-Item -Force $tarball
Write-Host "Building origin/main ($($commit.Substring(0, 8)))" -ForegroundColor Cyan
$src = Join-Path $source 'src'
$app = Join-Path $stage 'MindAttic.Orchestrator'
$sidebarApp = Join-Path $stage 'MindAttic.SideBar'
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force $app | Out-Null
$workspace = Split-Path -Parent $PSScriptRoot
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddHHmmss')

function Invoke-Publish([string]$Project, [string]$Output, [string[]]$Extra = @()) {
    Write-Host "Publishing $Project -> $Output" -ForegroundColor Cyan
    dotnet publish (Join-Path $src (ConvertTo-OsPath "$Project\$Project.csproj")) --configuration Release --output $Output @Extra | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Publishing $Project failed." }
}

# The whole-number version (M.ORCH-T1888), counted on the commit it ships: the archive has no .git of its own to ask.
$orchestratorVersion = (& (Join-Path $PSScriptRoot 'version.ps1') -Ref $commit).TrimStart('v')
Write-Host "Version v$orchestratorVersion" -ForegroundColor Cyan
# The headless daemon exe beside the dashboard exe, where the installer looks for it (Installer.InstallDaemonCopy, M.ORCH-T1944, M.ORCH-T2005).
$daemonStage = Join-Path $out 'daemon'
if (Test-Path $daemonStage) { Remove-Item -Recurse -Force $daemonStage }
Invoke-Publish 'MindAttic.SideBar.Daemon' $daemonStage @('--runtime', $rid, '--self-contained', 'true', '/p:PublishSingleFile=true',
    '/p:IncludeNativeLibrariesForSelfExtract=true', '/p:DebugType=None')
$daemonExe = Join-Path $daemonStage "MindAttic.Orchestrator.Daemon$exeSuffix"
if (-not (Test-Path $daemonExe)) { throw "Publishing the daemon produced no MindAttic.Orchestrator.Daemon$exeSuffix." }
Copy-Item $daemonExe $app -Force
Remove-Item -Recurse -Force $daemonStage
Invoke-Publish 'MindAttic.SideBar.Cli' (Join-Path $app 'Cli') @('--framework', $(if ($onWindows) { 'net10.0-windows' } else { 'net10.0' }), "-p:MindAtticRoot=$workspace", '/p:DebugType=None')
# UiHost in UiHost\, the backend the Electron app finds in ..\..\MindAttic.Orchestrator\UiHost, as run.ps1 installs it (M.ORCH-T3712).
Invoke-Publish 'MindAttic.SideBar.UiHost' (Join-Path $app 'UiHost') @('--runtime', $rid, '--self-contained', 'true', "-p:OrchestratorVersion=$orchestratorVersion.0.0",
    "-p:MindAtticRoot=$workspace", '/p:DebugType=None')
# SideBar's Electron app in MindAttic.SideBar\Electron\ (M.ORCH-T4950), and ChatHost's exe in the engine's ChatHost\ (M.ORCH-T3713), packaged from the
# export by check-electron.ps1 as run.ps1 packages them. The export has no .git, so the kit writes the app into this checkout's
# artifacts\Release and versions it with this checkout's version.ps1, counted to the shipped commit.
$env:ORCHESTRATOR_VERSION_REF = $commit
try { & (Join-Path $PSScriptRoot (ConvertTo-OsPath 'tools\check-electron.ps1')) -Repo $source -Workspace $workspace -Package }
finally { Remove-Item Env:ORCHESTRATOR_VERSION_REF -ErrorAction SilentlyContinue }
if ($LASTEXITCODE -ne 0) { throw 'Packaging the Electron app and ChatHost failed.' }
$electron = Join-Path $PSScriptRoot (ConvertTo-OsPath 'artifacts\Release\MindAttic.SideBar.Electron')
if (-not (Test-Path (Join-Path $electron "MindAttic.SideBar.Electron$exeSuffix"))) { throw "Packaging produced no $electron\MindAttic.SideBar.Electron$exeSuffix." }
New-Item -ItemType Directory -Force $sidebarApp | Out-Null
Copy-Item -LiteralPath $electron -Destination (Join-Path $sidebarApp 'Electron') -Recurse
New-Item -ItemType Directory -Force (Join-Path $app 'ChatHost') | Out-Null
Copy-Item -LiteralPath (Join-Path $src (ConvertTo-OsPath "MindAttic.SideBar.ChatHost\dist\MindAttic.Orchestrator.ChatHost$exeSuffix")) -Destination (Join-Path $app 'ChatHost')
foreach ($part in 'TermHost', 'Gateway') { # legacy runtime name, kept so live CLIs and v163 peers keep working
    $project = "MindAttic.SideBar.$part"
    $version = ([xml](Get-Content (Join-Path $src (ConvertTo-OsPath "$project\$project.csproj")))).Project.PropertyGroup.Version | Where-Object { $_ } | Select-Object -First 1
    if (-not $version) { $version = '1.0.0' }
    Invoke-Publish $project (Join-Path $app "$part\$version-$stamp") @('/p:DebugType=None')
}

$toolStore = Join-Path $(if ($onWindows) { $env:USERPROFILE } else { $HOME }) (ConvertTo-OsPath '.dotnet\tools\.store\mindattic.tickets.cli')
$tickets = Get-ChildItem $toolStore -Recurse -Filter 'tickets.dll' -ErrorAction SilentlyContinue | Sort-Object FullName | Select-Object -Last 1
if (-not $tickets) { throw "No installed tickets tool under $toolStore." }
Write-Host "Copying the tickets tool from $($tickets.DirectoryName)" -ForegroundColor Cyan
if ($onWindows) {
    robocopy $tickets.DirectoryName (Join-Path $stage 'Tickets') /E /NFL /NDL /NJH /NJS /NP /XF *.pdb | Out-Null
    if ($LASTEXITCODE -ge 8) { throw 'Copying the tickets tool failed.' }
} else {
    Copy-Item -LiteralPath $tickets.DirectoryName -Destination (Join-Path $stage 'Tickets') -Recurse
    Get-ChildItem (Join-Path $stage 'Tickets') -Recurse -Filter *.pdb | Remove-Item -Force
}

# The settings cog opens MindAttic.Vault.Desktop (VaultDesktopContract.DefaultExePath: %LOCALAPPDATA%\MindAttic\Vault.Desktop).
if ($onWindows) {
    $vault = Join-Path $env:LOCALAPPDATA 'MindAttic\Vault.Desktop'
    if (-not (Test-Path (Join-Path $vault 'MindAttic.Vault.Desktop.Wpf.exe'))) { throw "No installed Vault.Desktop at $vault." }
    Write-Host "Copying Vault.Desktop from $vault" -ForegroundColor Cyan
    robocopy $vault (Join-Path $stage 'Vault.Desktop') /E /NFL /NDL /NJH /NJS /NP /XF *.pdb *.stale-* | Out-Null
    if ($LASTEXITCODE -ge 8) { throw 'Copying Vault.Desktop failed.' }
} else { Write-Host "Skipping Vault.Desktop: Windows only." -ForegroundColor DarkYellow }

# The installer a new user runs. Every app has one deployed copy in the Release folder (MAT-T550): the Orchestrator in
# <Release folder>\MindAttic.Orchestrator (where its daemon installs itself, Core's Installer), and SideBar's Electron app in
# <Release folder>\MindAttic.SideBar\Electron. The Release folder is
# MINDATTIC_RELEASE, else setup.json's ReleaseFolder, else R:\Apps on a PC with an R: drive, else C:\Apps, else per-user
# Programs; it is kept in MINDATTIC_RELEASE so the Orchestrator finds it. The tickets tool goes beside the Orchestrator with a shim on the user's
# PATH. Then the dashboard opens on its Welcome window.
if ($onWindows) {
@'
param([string]$Release, [switch]$DryRun) # -DryRun: copy only; no PATH or variable change, no dashboard
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
Get-ChildItem $here -Recurse -File | Unblock-File
if (-not $Release) { $Release = [Environment]::GetEnvironmentVariable('MINDATTIC_RELEASE', 'User') }
if (-not $Release) {
    $setup = Join-Path $env:LOCALAPPDATA 'MindAttic\Setup\setup.json'
    try { if (Test-Path $setup) { $Release = (Get-Content $setup -Raw | ConvertFrom-Json).ReleaseFolder } } catch { }
}
if (-not $Release) { $Release = if (Test-Path 'R:\') { 'R:\Apps' } else { 'C:\Apps' } }
try { New-Item -ItemType Directory -Force $Release | Out-Null; $probe = Join-Path $Release '.write-test'; [IO.File]::WriteAllText($probe, ''); Remove-Item $probe }
catch { $Release = Join-Path $env:LOCALAPPDATA 'Programs'; Write-Host "The Release folder isn't writable: installing under $Release." -ForegroundColor Yellow }
$Release = $Release.TrimEnd('\')
$orchestrator = Join-Path $Release 'MindAttic.Orchestrator'
$sidebar = Join-Path $Release 'MindAttic.SideBar'
Get-Process 'MindAttic.SideBar.Electron' -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$sidebar\*" } | Stop-Process -Force
Get-Process 'MindAttic.Orchestrator.Wpf', 'MindAttic.Orchestrator.Desktop', 'MindAttic.Orchestrator', 'MindAttic.Orchestrator.Daemon', 'MindAttic.Orchestrator.WpfShell', 'MindAttic.Orchestrator.UiHost',
    'MindAttic.Orchestrator.Electron', 'MindAttic.Orchestrator.ChatHost' -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -like "$orchestrator\*" } | Stop-Process -Force
Write-Host "Installing MindAttic.Orchestrator into $orchestrator" -ForegroundColor Cyan
robocopy (Join-Path $here 'MindAttic.Orchestrator') $orchestrator /E /R:2 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'Copying MindAttic.Orchestrator failed.' }
Write-Host "Installing MindAttic SideBar's dashboard into $sidebar" -ForegroundColor Cyan
robocopy (Join-Path $here 'MindAttic.SideBar') $sidebar /E /R:2 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'Copying MindAttic.SideBar failed.' }
$vaultDir = if ($DryRun) { Join-Path $Release 'Vault.Desktop' } else { Join-Path $env:LOCALAPPDATA 'MindAttic\Vault.Desktop' }
Get-Process 'MindAttic.Vault.Desktop.Wpf' -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$vaultDir\*" } | Stop-Process -Force
Write-Host "Installing Vault.Desktop (settings) into $vaultDir" -ForegroundColor Cyan
robocopy (Join-Path $here 'Vault.Desktop') $vaultDir /E /R:2 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'Copying Vault.Desktop failed.' }
$ticketsDir = Join-Path $orchestrator 'Tickets'
robocopy (Join-Path $here 'Tickets') $ticketsDir /E /R:2 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'Copying the tickets tool failed.' }
$bin = Join-Path $orchestrator 'bin'
New-Item -ItemType Directory -Force $bin | Out-Null
"@dotnet `"$ticketsDir\tickets.dll`" %*" | Set-Content -Encoding ASCII (Join-Path $bin 'tickets.cmd')
"#!/bin/sh`nexec dotnet `"$($ticketsDir -replace '\\','/')/tickets.dll`" `"`$@`"" | Set-Content -Encoding ASCII (Join-Path $bin 'tickets')
if ($DryRun) { Write-Host "Dry run: installed into $Release; PATH and the dashboard left alone." -ForegroundColor Green; return }
[Environment]::SetEnvironmentVariable('MINDATTIC_RELEASE', "$Release\", 'User')
$env:MINDATTIC_RELEASE = "$Release\"
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($userPath -split ';') -notcontains $bin) { [Environment]::SetEnvironmentVariable('Path', ($bin + ';' + $userPath).TrimEnd(';'), 'User') }
Start-Process (Join-Path $sidebar 'Electron\MindAttic.SideBar.Electron.exe')
Write-Host 'Done: the dashboard is opening on its Welcome window.' -ForegroundColor Green
'@ | Set-Content -Encoding UTF8 (Join-Path $stage 'install.ps1')
"@powershell -NoProfile -ExecutionPolicy Bypass -File `"%~dp0install.ps1`"`r`n@pause" |
    Set-Content -Encoding ASCII (Join-Path $stage 'Install.cmd')
} else {
# The Unix installer: a pwsh script copying into ~/Applications (macOS) or ~/.local/share/MindAttic (Linux), with install.sh to start it (M.ORCH-T4748).
@'
param([string]$Release, [switch]$DryRun) # -DryRun: copy only; no shim, no app start
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$isMac = (Test-Path -LiteralPath '/System/Library') -and -not (Test-Path -LiteralPath '/proc/version')
if (-not $Release) { $Release = $env:MINDATTIC_RELEASE }
if (-not $Release) { $Release = if ($isMac) { Join-Path $HOME 'Applications' } else { Join-Path $HOME '.local/share/MindAttic' } }
$Release = $Release.TrimEnd('/')
$orchestrator = Join-Path $Release 'MindAttic.Orchestrator'
$sidebar = Join-Path $Release 'MindAttic.SideBar'
Write-Host "Installing MindAttic.Orchestrator into $orchestrator and SideBar's dashboard into $sidebar" -ForegroundColor Cyan
New-Item -ItemType Directory -Force $orchestrator, $sidebar | Out-Null
Copy-Item -Path (Join-Path $here 'MindAttic.Orchestrator/*') -Destination $orchestrator -Recurse -Force
Copy-Item -Path (Join-Path $here 'MindAttic.SideBar/*') -Destination $sidebar -Recurse -Force
$ticketsDir = Join-Path $orchestrator 'Tickets'
Copy-Item -LiteralPath (Join-Path $here 'Tickets') -Destination $orchestrator -Recurse -Force
$bin = Join-Path $orchestrator 'bin'
New-Item -ItemType Directory -Force $bin | Out-Null
"#!/bin/sh`nexec dotnet `"$ticketsDir/tickets.dll`" `"`$@`"" | Set-Content -Encoding ASCII (Join-Path $bin 'tickets')
Get-ChildItem $orchestrator, $sidebar -Recurse -File | Where-Object { $_.Name -in 'MindAttic.SideBar.Electron', 'MindAttic.Orchestrator.UiHost', 'MindAttic.Orchestrator.Daemon', 'MindAttic.Orchestrator.ChatHost', 'sidebar', 'orchestrator' -or $_.FullName -like '*/bin/tickets' } | ForEach-Object { chmod +x $_.FullName }
if ($DryRun) { Write-Host "Dry run: installed into $Release; the shim and the app left alone." -ForegroundColor Green; return }
Write-Host "Add $bin to your PATH and set MINDATTIC_RELEASE=$Release/ (shell profile)." -ForegroundColor Yellow
$exe = Join-Path $sidebar 'Electron/MindAttic.SideBar.Electron'
if (Test-Path $exe) { Start-Process $exe; Write-Host 'Done: the dashboard is opening on its Welcome window.' -ForegroundColor Green }
'@ | Set-Content -Encoding UTF8 (Join-Path $stage 'install.ps1')
"#!/bin/sh`nexec pwsh -NoProfile -File `"`$(dirname `"`$0`")/install.ps1`" `"`$@`"`n" | Set-Content -Encoding ASCII -NoNewline (Join-Path $stage 'install.sh')
}

$zip = Join-Path $out "MindAttic.Orchestrator-$Tag.zip"
if (-not $onWindows) { $zip = Join-Path $out "MindAttic.Orchestrator-$Tag-$rid.tar.gz" }
if (Test-Path $zip) { Remove-Item -Force $zip }
Write-Host "Zipping $stage -> $zip" -ForegroundColor Cyan
if ($onWindows) { Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -CompressionLevel Optimal }
else { & $tarExe -czf $zip -C $stage .; if ($LASTEXITCODE -ne 0) { throw 'Packing the release failed.' } }
Remove-Item -Recurse -Force $source
Write-Host ("Built {0} ({1:N0} MB)" -f $zip, ((Get-Item $zip).Length / 1MB)) -ForegroundColor Green

if (-not $Publish) { Write-Host "Not published. To publish: .\release.ps1 -Publish -Tag $Tag"; return }

$notes = @"
Unzip anywhere and double-click **Install.cmd**. It installs the Orchestrator into the Release folder (R:\Apps, or C:\Apps when there's no R: drive), puts ``tickets``
on your PATH, and opens the dashboard. Its Welcome window installs the tools (git, the GitHub CLI, Claude Code, Python, the .NET 10
runtimes), signs you in to GitHub and Claude, and sets up a workspace: an empty one for your own repos, or MindAttic's.

To drive it from your phone over Tailscale and Remote Desktop, see
[docs/TAILSCALE.md](https://github.com/mindattic/MindAttic.Orchestrator/blob/main/docs/TAILSCALE.md).
"@
gh release create $Tag $zip --repo mindattic/MindAttic.Orchestrator --title "MindAttic Orchestrator $Tag" --notes $notes --target $commit
if ($LASTEXITCODE -ne 0) { throw 'gh release create failed.' }
Write-Host "Published $Tag" -ForegroundColor Green
