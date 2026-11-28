[CmdletBinding(SupportsShouldProcess, ConfirmImpact='High')]
param([Parameter(Mandatory)][ValidatePattern('^\d{8}-\d{6}$')][string]$ReleaseId, [int]$ApiPort=5100)
$ErrorActionPreference='Stop'; Set-StrictMode -Version Latest
Import-Module WebAdministration
$root='C:\LCGroup'; $source="$root\Releases\$ReleaseId"
if (-not (Test-Path "$source\API\UniversityDemo.Api.dll") -or -not (Test-Path "$source\Web\index.html")) { throw 'La version solicitada no contiene una copia completa.' }
if (-not $PSCmdlet.ShouldProcess($source, 'Restore archived application files')) { return }
$failed="$root\Releases\failed-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
New-Item -ItemType Directory -Path "$failed\API","$failed\Web" -Force | Out-Null
Stop-WebAppPool 'LCGroup-API'; Stop-WebAppPool 'LCGroup-Web'
try {
    Copy-Item "$root\API\*" "$failed\API" -Recurse -Force -ErrorAction SilentlyContinue
    Copy-Item "$root\Web\*" "$failed\Web" -Recurse -Force -ErrorAction SilentlyContinue
    Get-ChildItem "$root\API" -Force | Remove-Item -Recurse -Force
    Get-ChildItem "$root\Web" -Force | Remove-Item -Recurse -Force
    Copy-Item "$source\API\*" "$root\API" -Recurse -Force
    Copy-Item "$source\Web\*" "$root\Web" -Recurse -Force
    Start-WebAppPool 'LCGroup-API'; Start-WebAppPool 'LCGroup-Web'
    Invoke-WebRequest "http://127.0.0.1:$ApiPort/api/health/ready" -Headers @{'X-Forwarded-Proto'='https'} -UseBasicParsing -TimeoutSec 30 | Out-Null
    Write-Host "Rollback a $ReleaseId completado. La version sustituida esta en $failed"
} catch { Start-WebAppPool 'LCGroup-API' -ErrorAction SilentlyContinue; Start-WebAppPool 'LCGroup-Web' -ErrorAction SilentlyContinue; throw }
