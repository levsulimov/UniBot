$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$knownHosts = Join-Path $projectRoot '.tools/tunnel-known-hosts'
$null = New-Item -ItemType Directory -Path (Join-Path $projectRoot '.tools') -Force
$sshCommand = Get-Command ssh -ErrorAction SilentlyContinue
$sshPath = if ($sshCommand) { $sshCommand.Source } else { 'C:/Program Files/Git/usr/bin/ssh.exe' }
if (-not (Test-Path -LiteralPath $sshPath)) { throw 'SSH not found. Install OpenSSH Client or Git for Windows.' }
$response = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/api/calculator/catalog' -UseBasicParsing -TimeoutSec 5
if ($response.StatusCode -ne 200) { throw 'Start UniBot on port 3000 first: npm.cmd start' }
Write-Host 'Temporary HTTPS tunnel to UniBot on port 3000. Keep this terminal open; Ctrl+C stops the tunnel.'
Write-Host 'Copy the HTTPS URL below to MAX mini-app settings. A restart can change the URL.'
& $sshPath -o StrictHostKeyChecking=accept-new -o "UserKnownHostsFile=$knownHosts" -o ConnectTimeout=15 -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes -T -R 80:127.0.0.1:3000 nokey@localhost.run
exit $LASTEXITCODE
