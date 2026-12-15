<#
.SYNOPSIS
    Publishes the mesh rendezvous (src/MindAttic.SideBar.Rendezvous) and installs or updates it as a systemd service on a Linux
    box, mindattic-01 by default (M.ORCH-T5157, docs/electron/rendezvous-runbook.md section "mindattic-01 (Linux)").

.DESCRIPTION
    Every step is idempotent: run it again after any change to update the binaries and the unit and restart the service.
      1. dotnet publish linux-x64, framework-dependent (the box has the .NET 10 runtime from Ubuntu's packages).
      2. Copies it to <InstallRoot>/app, made as a whole new folder and swapped in, owned by root and read-only to the service.
      3. Makes the unprivileged system user, <InstallRoot>/state (the user's own, mode 0700) and the systemd unit.
      4. With -Certify and no certificate on the box yet: keygen on the box as the service user (the private key, a 0600 PEM,
         never leaves it), fetches the public CSR, issues it here with orchestrator mesh rendezvous issue (this machine must be
         an issuer) and copies the mesh root and the issued certificate to the box.
      5. Enables and restarts the service once the root, certificate and key are all in place, then shows its start log line.

.EXAMPLE
    pwsh scripts/deploy-rendezvous.ps1 -Certify     # first install
    pwsh scripts/deploy-rendezvous.ps1              # update
#>
param(
    [string]$Box = "root@100.78.183.37",
    [string]$IdentityFile = "$HOME/.ssh/mindattic-hetzner",
    [string]$InstallRoot = "/mnt/HC_Volume_107837455/rendezvous",
    [string]$ServiceUser = "rendezvous",
    [string]$Unit = "mindattic-rendezvous",
    [int]$Port = 7446,
    [int]$EchoPort = 7446,
    [string]$CertName = "mindattic-01",
    [switch]$Certify,
    [switch]$SkipPublish
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$work = Join-Path ([IO.Path]::GetTempPath()) "mindattic-rendezvous-deploy"
$ssh = @("-o", "BatchMode=yes", "-i", $IdentityFile)

function Invoke-Box([string]$script) {
    # Base64 of the LF-only text, so nothing in it is quoted twice and Windows PowerShell's pipe adds no BOM or CRs.
    $encoded = [Convert]::ToBase64String([Text.UTF8Encoding]::new($false).GetBytes($script.Replace("`r`n", "`n")))
    & ssh @ssh $Box "echo $encoded | base64 -d | bash"
    if ($LASTEXITCODE -ne 0) { throw "the box's step failed (exit $LASTEXITCODE)" }
}

New-Item -ItemType Directory -Force $work | Out-Null
$publish = Join-Path $work "app"
$archive = Join-Path $work "app.tar.gz"
if (-not $SkipPublish) {
    if (Test-Path $publish) { Remove-Item -Recurse -Force $publish }
    dotnet publish (Join-Path $repo "src/MindAttic.SideBar.Rendezvous") -c Release -r linux-x64 --self-contained false -o $publish -v q -nologo
    if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed" }
}
if (Test-Path $archive) { Remove-Item -Force $archive }
tar -czf $archive -C $publish .
if ($LASTEXITCODE -ne 0) { throw "tar failed" }
& scp @ssh $archive "${Box}:/tmp/mindattic-rendezvous.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "scp failed" }

$state = "$InstallRoot/state"
$dll = "$InstallRoot/app/MindAttic.Orchestrator.Rendezvous.dll"
Invoke-Box @"
set -euo pipefail
id -u $ServiceUser >/dev/null 2>&1 || useradd --system --user-group --no-create-home --home-dir $state --shell /usr/sbin/nologin $ServiceUser
install -d -o root -g root -m 0755 $InstallRoot
install -d -o $ServiceUser -g $ServiceUser -m 0700 $state
rm -rf $InstallRoot/app.new && install -d -o root -g root -m 0755 $InstallRoot/app.new
tar -xzf /tmp/mindattic-rendezvous.tar.gz -C $InstallRoot/app.new --no-same-owner && rm -f /tmp/mindattic-rendezvous.tar.gz
chmod -R u=rwX,go=rX $InstallRoot/app.new
rm -rf $InstallRoot/app.old; [ -d $InstallRoot/app ] && mv $InstallRoot/app $InstallRoot/app.old; mv $InstallRoot/app.new $InstallRoot/app
cat > /etc/systemd/system/$Unit.service <<'UNIT'
[Unit]
Description=MindAttic mesh rendezvous and relay (M.ORCH-T5157)
Wants=network-online.target
After=network-online.target
RequiresMountsFor=$InstallRoot
ConditionPathExists=$state/rendezvous.cer

[Service]
User=$ServiceUser
Group=$ServiceUser
WorkingDirectory=$state
Environment=HOME=$state DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1
ExecStart=/usr/bin/dotnet $dll --root $state/root.cer --cert $state/rendezvous.cer --key $state/rendezvous.key --rosters $state/rosters --port $Port --echo-port $EchoPort --snapshot $state/presence.json
Restart=always
RestartSec=5
NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=$state
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=yes
RestrictSUIDSGID=yes
LockPersonality=yes
CapabilityBoundingSet=
AmbientCapabilities=
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
"@

if ($Certify) {
    $csr = Join-Path $work "rendezvous.csr"
    $cer = Join-Path $work "rendezvous.cer"
    $has = (& ssh @ssh $Box "test -f $state/rendezvous.cer && echo yes || echo no").Trim()
    if ($has -eq "yes") { Write-Host "The box already has its certificate; -Certify left it as it is." }
    else {
        Invoke-Box @"
set -euo pipefail
cd $state
[ -f rendezvous.key ] || runuser -u $ServiceUser -- env HOME=$state DOTNET_NOLOGO=1 /usr/bin/dotnet $dll keygen --key $state/rendezvous.key --csr $state/rendezvous.csr
"@
        & scp @ssh "${Box}:$state/rendezvous.csr" $csr
        if ($LASTEXITCODE -ne 0) { throw "fetching the CSR failed" }
        orchestrator mesh rendezvous issue $csr --name $CertName --out $cer
        if ($LASTEXITCODE -ne 0) { throw "orchestrator mesh rendezvous issue failed (exit $LASTEXITCODE): is this machine an issuer?" }
        $root = Join-Path $env:LOCALAPPDATA "MindAttic/Orchestrator/mesh/root.cer"
        & scp @ssh $root $cer "${Box}:/tmp/"
        if ($LASTEXITCODE -ne 0) { throw "copying the certificates failed" }
        Invoke-Box @"
set -euo pipefail
install -o $ServiceUser -g $ServiceUser -m 0644 /tmp/root.cer $state/root.cer
install -o $ServiceUser -g $ServiceUser -m 0644 /tmp/rendezvous.cer $state/rendezvous.cer
rm -f /tmp/root.cer /tmp/rendezvous.cer
"@
    }
}

Invoke-Box @"
set -euo pipefail
if [ -f $state/root.cer ] && [ -f $state/rendezvous.cer ] && [ -f $state/rendezvous.key ]; then
  systemctl enable --quiet $Unit
  systemctl restart $Unit
  sleep 4
  systemctl is-active $Unit
  journalctl -u $Unit --since -1min --no-pager -o cat | grep -m1 'rendezvous serving' || { journalctl -u $Unit -n 30 --no-pager; exit 1; }
else
  echo 'Installed; not started: root.cer, rendezvous.cer and rendezvous.key are not all in $state yet (run with -Certify).'
fi
"@
