[CmdletBinding()]
param(
    [string]$SourceRoot,
    [string]$OutputRoot,
    [ValidatePattern('^[0-9a-fA-F]{7,64}$')][string]$CommitSha,
    [ValidatePattern('^[1-9][0-9]*$')][string]$RunNumber
)

$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$scriptRoot=$PSScriptRoot
if([string]::IsNullOrWhiteSpace($scriptRoot)){$scriptRoot=Split-Path -Parent $MyInvocation.MyCommand.Path}
if([string]::IsNullOrWhiteSpace($SourceRoot)){$SourceRoot=(Resolve-Path (Join-Path $scriptRoot '..\..')).Path}
if([string]::IsNullOrWhiteSpace($OutputRoot)){$OutputRoot=Join-Path (Resolve-Path (Join-Path $scriptRoot '..')).Path 'artifacts\release'}

function Invoke-NativeCommand {
    param(
        [Parameter(Mandatory)][string]$FilePath,
        [Parameter(Mandatory)][string[]]$ArgumentList,
        [Parameter(Mandatory)][string]$WorkingDirectory,
        [Parameter(Mandatory)][string]$Description
    )

    Push-Location -LiteralPath $WorkingDirectory
    try {
        & $FilePath @ArgumentList
        $exitCode=$LASTEXITCODE
        if($exitCode -ne 0){throw "$Description falló con código de salida $exitCode."}
    }
    finally { Pop-Location }
}

$sourcePath=(Resolve-Path -LiteralPath $SourceRoot).Path
$webSource=Join-Path $sourcePath 'web'
$apiProject=Join-Path $sourcePath 'server\UniversityDemo.Api.csproj'
$iisSource=Join-Path $sourcePath 'production\iis'

foreach($requiredPath in @(
    $webSource,
    (Join-Path $webSource 'package.json'),
    (Join-Path $webSource 'package-lock.json'),
    $apiProject,
    (Join-Path $iisSource 'frontend.web.config'),
    (Join-Path $iisSource 'api.web.config')
)){
    if(-not(Test-Path -LiteralPath $requiredPath)){throw "Falta un archivo o directorio requerido: $requiredPath"}
}

$productionSettings=Get-Content -LiteralPath (Join-Path $sourcePath 'server\appsettings.Production.json') -Raw | ConvertFrom-Json
if($productionSettings.AllowedHosts -ne '*'){
    throw 'appsettings.Production.json no debe fijar un dominio; Production__PublicOrigin es la fuente de verdad.'
}
$frontendConfig=Get-Content -LiteralPath (Join-Path $iisSource 'frontend.web.config') -Raw
if($frontendConfig -notmatch '<set\s+name="HTTP_X_FORWARDED_HOST"\s+value="\{HTTP_HOST\}"\s*/>'){
    throw 'frontend.web.config no conserva el host público en X-Forwarded-Host.'
}
$programSource=Get-Content -LiteralPath (Join-Path $sourcePath 'server\Program.cs') -Raw
if($programSource -notmatch 'KnownProxies\.Add\(IPAddress\.Loopback\)' -or
   $programSource -notmatch 'Production:PublicOrigin debe ser un origen HTTPS'){
    throw 'Program.cs no contiene la validación requerida del proxy confiable y del origen público HTTPS.'
}

$npm=(Get-Command npm.cmd -ErrorAction SilentlyContinue)
if($null -eq $npm){$npm=Get-Command npm -ErrorAction SilentlyContinue}
if($null -eq $npm){throw 'No se encontró npm. Instale Node.js 24 con npm y vuelva a intentarlo.'}
$dotnet=Get-Command dotnet -ErrorAction SilentlyContinue
if($null -eq $dotnet){throw 'No se encontró dotnet. Instale .NET SDK 10 y vuelva a intentarlo.'}

$outputPath=[IO.Path]::GetFullPath($OutputRoot)
$outputParent=Split-Path -Parent $outputPath
if([string]::IsNullOrWhiteSpace($outputParent)){throw "OutputRoot no es válido: $OutputRoot"}
New-Item -ItemType Directory -Path $outputParent -Force | Out-Null

$stagingRoot=Join-Path $outputParent ('.release-staging-'+[Guid]::NewGuid().ToString('N'))
$webOutput=Join-Path $stagingRoot 'Web'
$apiOutput=Join-Path $stagingRoot 'API'
$backupToolsOutput=Join-Path $stagingRoot 'Tools\Backup'
$completed=$false

try {
    New-Item -ItemType Directory -Path $webOutput,$apiOutput,$backupToolsOutput -Force | Out-Null
    Copy-Item -Path (Join-Path $sourcePath 'production\backup\*') -Destination $backupToolsOutput -Recurse -Force

    Invoke-NativeCommand -FilePath $npm.Source -ArgumentList @('ci') -WorkingDirectory $webSource -Description 'npm ci'
    Invoke-NativeCommand -FilePath $npm.Source -ArgumentList @('run','build') -WorkingDirectory $webSource -Description 'La compilación de React'

    $webDist=Join-Path $webSource 'dist'
    $webDistFiles=@(Get-ChildItem -LiteralPath $webDist -Recurse -File -ErrorAction Stop)
    if($webDistFiles.Count -eq 0){throw 'La compilación de React no produjo archivos en web\dist.'}
    Copy-Item -Path (Join-Path $webDist '*') -Destination $webOutput -Recurse -Force
    Copy-Item -LiteralPath (Join-Path $iisSource 'frontend.web.config') -Destination (Join-Path $webOutput 'web.config') -Force

    $projectDirectory=Split-Path -Parent $apiProject
    Invoke-NativeCommand -FilePath $dotnet.Source -ArgumentList @('restore',$apiProject,'--runtime','win-x64') -WorkingDirectory $projectDirectory -Description 'dotnet restore win-x64'
    Invoke-NativeCommand -FilePath $dotnet.Source -ArgumentList @('build',$apiProject,'--configuration','Release','--runtime','win-x64','--no-restore','-p:SelfContained=false') -WorkingDirectory $projectDirectory -Description 'dotnet build win-x64'
    Invoke-NativeCommand -FilePath $dotnet.Source -ArgumentList @('publish',$apiProject,'--configuration','Release','--runtime','win-x64','--self-contained','false','--output',$apiOutput,'--no-build','--no-restore') -WorkingDirectory $projectDirectory -Description 'dotnet publish win-x64 framework-dependent'
    Copy-Item -LiteralPath (Join-Path $iisSource 'api.web.config') -Destination (Join-Path $apiOutput 'web.config') -Force

    $requiredReleaseFiles=@(
        (Join-Path $webOutput 'index.html'),
        (Join-Path $webOutput 'web.config'),
        (Join-Path $apiOutput 'UniversityDemo.Api.dll'),
        (Join-Path $apiOutput 'UniversityDemo.Api.deps.json'),
        (Join-Path $apiOutput 'UniversityDemo.Api.runtimeconfig.json'),
        (Join-Path $apiOutput 'web.config')
    )
    foreach($requiredFile in $requiredReleaseFiles){
        if(-not(Test-Path -LiteralPath $requiredFile -PathType Leaf)){throw "El paquete está incompleto; falta $requiredFile"}
        if((Get-Item -LiteralPath $requiredFile).Length -eq 0){throw "El paquete contiene un archivo vacío: $requiredFile"}
    }

    $copiedWebFiles=@(Get-ChildItem -LiteralPath $webOutput -Recurse -File | Where-Object Name -ne 'web.config')
    if($copiedWebFiles.Count -ne $webDistFiles.Count){
        throw "La copia de React está incompleta: se esperaban $($webDistFiles.Count) archivos y se encontraron $($copiedWebFiles.Count)."
    }
    if(@(Get-ChildItem -LiteralPath $apiOutput -Recurse -File).Count -lt 4){throw 'La publicación de la API está incompleta.'}

    if(-not[string]::IsNullOrWhiteSpace($CommitSha) -or -not[string]::IsNullOrWhiteSpace($RunNumber)){
        if([string]::IsNullOrWhiteSpace($CommitSha) -or [string]::IsNullOrWhiteSpace($RunNumber)){
            throw 'CommitSha y RunNumber deben proporcionarse juntos.'
        }
        [ordered]@{
            CommitSha=$CommitSha.ToLowerInvariant()
            RunNumber=$RunNumber
            RuntimeIdentifier='win-x64'
            DeploymentTarget='Windows Server 2022 / IIS'
            FrameworkDependent=$true
        } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $stagingRoot 'release.json') -Encoding UTF8
    }

    $manifest=@(Get-ChildItem -LiteralPath $stagingRoot -Recurse -File | ForEach-Object {
        [pscustomobject]@{
            Path=$_.FullName.Substring($stagingRoot.Length+1)
            Sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
        }
    })
    if($manifest.Count -eq 0){throw 'No se pudo generar el manifiesto porque el paquete está vacío.'}
    $manifest | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Join-Path $stagingRoot 'manifest.json') -Encoding UTF8

    if(Test-Path -LiteralPath $outputPath){Remove-Item -LiteralPath $outputPath -Recurse -Force}
    Move-Item -LiteralPath $stagingRoot -Destination $outputPath
    $completed=$true
}
finally {
    if(-not $completed -and (Test-Path -LiteralPath $stagingRoot)){
        Remove-Item -LiteralPath $stagingRoot -Recurse -Force
    }
}

Write-Host "Release preparada y verificada en $outputPath" -ForegroundColor Green
