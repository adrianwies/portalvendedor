[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string]$PackageRoot,
    [string]$PublicHealthUrl,
    [switch]$DemoMode,
    [int]$ApiPort = 5100
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Import-Module WebAdministration
$root = 'C:\LCGroup'
$api = "$root\API"; $web = "$root\Web"
$releaseId = Get-Date -Format 'yyyyMMdd-HHmmss'
$archive = "$root\Releases\$releaseId"
$packageApi = Join-Path $PackageRoot 'API'; $packageWeb = Join-Path $PackageRoot 'Web'
$requiredPackageFiles=@(
    (Join-Path $packageApi 'UniversityDemo.Api.dll'),
    (Join-Path $packageApi 'UniversityDemo.Api.deps.json'),
    (Join-Path $packageApi 'UniversityDemo.Api.runtimeconfig.json'),
    (Join-Path $packageApi 'web.config'),
    (Join-Path $packageWeb 'index.html'),
    (Join-Path $packageWeb 'web.config'),
    (Join-Path $PackageRoot 'manifest.json')
)
foreach($requiredFile in $requiredPackageFiles){if(-not(Test-Path -LiteralPath $requiredFile -PathType Leaf)){throw "Paquete incompleto: falta $requiredFile"}}
$manifest=[object[]](Get-Content -LiteralPath (Join-Path $PackageRoot 'manifest.json') -Raw | ConvertFrom-Json)
foreach($entry in $manifest){
    $manifestFile=Join-Path $PackageRoot ([string]$entry.Path)
    if(-not(Test-Path -LiteralPath $manifestFile -PathType Leaf)){throw "El manifiesto referencia un archivo ausente: $($entry.Path)"}
    if((Get-FileHash -LiteralPath $manifestFile -Algorithm SHA256).Hash -ne $entry.Sha256){throw "Hash inválido en el paquete: $($entry.Path)"}
}
$configuredOrigin=[Environment]::GetEnvironmentVariable('Production__PublicOrigin','Machine')
$originUri=$null
if([string]::IsNullOrWhiteSpace($configuredOrigin)){
    throw 'Falta la variable de máquina Production__PublicOrigin. Ejecute Set-ProductionSecrets.ps1 antes de desplegar.'
}
if(-not[Uri]::TryCreate($configuredOrigin,[UriKind]::Absolute,[ref]$originUri) -or
   $originUri.Scheme -ne 'https' -or $originUri.AbsolutePath -ne '/' -or
   -not[string]::IsNullOrEmpty($originUri.Query) -or
   -not[string]::IsNullOrEmpty($originUri.Fragment) -or
   -not[string]::IsNullOrEmpty($originUri.UserInfo)){
    throw 'Production__PublicOrigin debe contener un origen HTTPS válido sin ruta, consulta, fragmento ni credenciales.'
}
$legacyAllowedHosts=[Environment]::GetEnvironmentVariable('AllowedHosts','Machine')
if(-not[string]::IsNullOrWhiteSpace($legacyAllowedHosts)){
    throw 'Existe la variable de máquina AllowedHosts. Ejecute Set-ProductionSecrets.ps1 y recicle WAS antes de desplegar.'
}
if($DemoMode -and [string]::IsNullOrWhiteSpace($PublicHealthUrl) -and [string]::IsNullOrWhiteSpace($configuredOrigin)){
    throw 'En DemoMode indique -PublicHealthUrl o configure Production__PublicOrigin con la URL HTTPS de ngrok.'
}
if(-not[string]::IsNullOrWhiteSpace($PublicHealthUrl)){
    $healthUri=$null
    if(-not[Uri]::TryCreate($PublicHealthUrl,[UriKind]::Absolute,[ref]$healthUri) -or
       $healthUri.Scheme -ne 'https' -or $healthUri.Authority -ne $originUri.Authority){
        throw 'PublicHealthUrl debe usar HTTPS y el mismo host y puerto que Production__PublicOrigin.'
    }
}
if (-not $PSCmdlet.ShouldProcess("IIS release $releaseId", 'Deploy')) { return }

New-Item -ItemType Directory -Path "$archive\API", "$archive\Web" -Force | Out-Null
Copy-Item "$api\*" "$archive\API" -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item "$web\*" "$archive\Web" -Recurse -Force -ErrorAction SilentlyContinue
Set-Content -LiteralPath (Join-Path $api 'app_offline.htm') -Value '<h1>Actualizando LC Group</h1>' -Encoding utf8
Stop-WebAppPool 'LCGroup-API'; Stop-WebAppPool 'LCGroup-Web'
try {
    Get-ChildItem -LiteralPath $api -Force | Remove-Item -Recurse -Force
    Get-ChildItem -LiteralPath $web -Force | Remove-Item -Recurse -Force
    Copy-Item "$packageApi\*" $api -Recurse -Force
    Copy-Item "$packageWeb\*" $web -Recurse -Force
    Start-WebAppPool 'LCGroup-API'; Start-WebAppPool 'LCGroup-Web'
    $headers=@{'ngrok-skip-browser-warning'='true'}
    $health=if($PublicHealthUrl){$PublicHealthUrl.TrimEnd('/')}
            elseif(-not[string]::IsNullOrWhiteSpace($configuredOrigin)){"$($configuredOrigin.TrimEnd('/'))/api/health/ready"}
            else{"http://127.0.0.1:$ApiPort/api/health/ready"}
    $ok = $false
    for ($attempt=1; $attempt -le 12; $attempt++) {
        try { $response = Invoke-WebRequest -Uri $health -Headers $headers -UseBasicParsing -TimeoutSec 10; if ($response.StatusCode -eq 200) { $ok=$true; break } } catch { Start-Sleep -Seconds 5 }
    }
    if (-not $ok) { throw "La comprobacion de salud fallo: $health. Ejecute Rollback-Release.ps1 -ReleaseId $releaseId" }
    Set-Content -LiteralPath "$root\Releases\CURRENT" -Value $releaseId -Encoding ascii
    Write-Host "Version $releaseId desplegada. Copia anterior: $archive"
} catch {
    Start-WebAppPool 'LCGroup-API' -ErrorAction SilentlyContinue
    Start-WebAppPool 'LCGroup-Web' -ErrorAction SilentlyContinue
    throw
}
