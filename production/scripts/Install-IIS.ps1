[CmdletBinding(SupportsShouldProcess,DefaultParameterSetName='Production')]
param(
    [Parameter(Mandatory,ParameterSetName='Production')][ValidateNotNullOrEmpty()][string]$HostName,
    [Parameter(Mandatory,ParameterSetName='Production')][ValidateNotNullOrEmpty()][string]$CertificateThumbprint,
    [Parameter(Mandatory,ParameterSetName='Demo')][switch]$DemoMode,
    [ValidateRange(1,65535)][int]$WebPort=8080,
    [ValidateRange(1,65535)][int]$ApiPort=5100,
    [ValidateNotNullOrEmpty()][string]$SqlServiceIdentity='NT SERVICE\MSSQL$SQLEXPRESS'
)

$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest

$root='C:\LCGroup'
$appcmd=Join-Path $env:windir 'System32\inetsrv\appcmd.exe'
$arrModule='C:\Program Files\IIS\Application Request Routing\requestRouter.dll'
$rewriteModule=Join-Path $env:windir 'System32\inetsrv\rewrite.dll'
$paths=@(
    "$root\API","$root\Web","$root\Data\Documents","$root\Logs\API",
    "$root\Backups\Database","$root\Backups\TransactionLogs","$root\Backups\Documents",
    "$root\Backups\Logs","$root\Releases","$root\Staging","$root\Tools"
)
$features=@(
    'Web-Server','Web-WebSockets','Web-Static-Content','Web-Default-Doc','Web-Http-Errors',
    'Web-Http-Logging','Web-Request-Monitor','Web-Filtering','Web-Mgmt-Console'
)

function Test-IsAdministrator {
    $principal=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Invoke-CheckedNative {
    param([string]$File,[string[]]$Arguments,[string]$Description)
    & $File @Arguments | Out-Null
    if($LASTEXITCODE -ne 0){throw "$Description falló con código de salida $LASTEXITCODE."}
}

function Reset-SiteBindings {
    param([string]$SiteName)
    foreach($binding in @(Get-WebBinding -Name $SiteName -ErrorAction Stop)){
        Remove-WebBinding -Name $SiteName -Protocol $binding.protocol -BindingInformation $binding.bindingInformation -ErrorAction Stop
    }
}

function Test-BindingsEqual {
    param([string]$SiteName,[string[]]$Expected)
    $actual=@(Get-WebBinding -Name $SiteName -ErrorAction Stop | ForEach-Object {"$($_.protocol)|$($_.bindingInformation)"})
    if($actual.Count -ne $Expected.Count){return $false}
    foreach($binding in $Expected){if($actual -notcontains $binding){return $false}}
    return $true
}

if($WebPort -eq $ApiPort){throw 'WebPort y ApiPort deben ser diferentes.'}
if(-not(Test-IsAdministrator)){throw 'Ejecute este script como Administrador.'}
if(-not(Get-Module -ListAvailable -Name ServerManager)){throw 'No está disponible el módulo ServerManager de Windows Server.'}
if(-not(Get-Module -ListAvailable -Name WebAdministration)){throw 'No está disponible el módulo WebAdministration de IIS.'}
if(-not(Test-Path -LiteralPath $appcmd -PathType Leaf)){throw "No se encontró appcmd.exe: $appcmd"}
if(-not(Test-Path -LiteralPath $arrModule -PathType Leaf)){throw 'No se detectó IIS Application Request Routing 3.0.'}
if(-not(Test-Path -LiteralPath $rewriteModule -PathType Leaf)){throw 'No se detectó IIS URL Rewrite 2.1.'}

$certificate=$null
if(-not $DemoMode){
    $thumbprint=$CertificateThumbprint.Replace(' ','')
    if($thumbprint -notmatch '^[0-9A-Fa-f]{40,128}$'){throw 'CertificateThumbprint no tiene un formato válido.'}
    $certificate=Get-Item -LiteralPath "Cert:\LocalMachine\My\$thumbprint" -ErrorAction Stop
    if(-not $certificate.HasPrivateKey){throw 'El certificado HTTPS no contiene una clave privada.'}
}

# La simulación se separa deliberadamente de la ejecución. No consulta recursos que
# deberían haber sido creados por una operación anterior simulada.
if($WhatIfPreference){
    $null=$PSCmdlet.ShouldProcess(($features -join ', '),'Instalar o verificar características de IIS')
    foreach($path in $paths){$null=$PSCmdlet.ShouldProcess($path,'Crear o verificar directorio')}
    foreach($pool in 'LCGroup-Web','LCGroup-API'){
        $null=$PSCmdlet.ShouldProcess("IIS AppPool $pool",'Crear si no existe y configurar identidad, inicio permanente y runtime no administrado')
    }
    if($DemoMode){
        $null=$PSCmdlet.ShouldProcess('IIS Site LCGroup-Web',"Crear o reconciliar únicamente el binding http://127.0.0.1:$WebPort")
        $null=$PSCmdlet.ShouldProcess('IIS Site Default Web Site','Conservar sin modificaciones')
    }
    else{
        $null=$PSCmdlet.ShouldProcess('IIS Site LCGroup-Web',"Crear o reconciliar bindings http/https para $HostName y asociar el certificado $($certificate.Thumbprint)")
        $null=$PSCmdlet.ShouldProcess('IIS Site Default Web Site','Detener para evitar conflicto con el binding público')
    }
    $null=$PSCmdlet.ShouldProcess('IIS Site LCGroup-API',"Crear o reconciliar únicamente el binding http://127.0.0.1:$ApiPort")
    $null=$PSCmdlet.ShouldProcess('IIS ARR','Habilitar proxy, preservar Host, desactivar buffer de respuesta y configurar timeout para SSE')
    foreach($variable in 'HTTP_X_FORWARDED_PROTO','HTTP_X_FORWARDED_HOST'){
        $null=$PSCmdlet.ShouldProcess('IIS Site LCGroup-Web',"Permitir la variable de servidor $variable en URL Rewrite")
    }
    foreach($acl in @(
        "$root\Web -> IIS APPPOOL\LCGroup-Web: RX",
        "$root\API -> IIS APPPOOL\LCGroup-API: RX",
        "$root\Data\Documents -> IIS APPPOOL\LCGroup-API: M",
        "$root\Logs\API -> IIS APPPOOL\LCGroup-API: M",
        "$root\Backups\Database -> ${SqlServiceIdentity}: M",
        "$root\Backups\TransactionLogs -> ${SqlServiceIdentity}: M"
    )){$null=$PSCmdlet.ShouldProcess($acl,'Configurar ACL')}
    $null=$PSCmdlet.ShouldProcess('IIS Site LCGroup-API','Habilitar precarga y arrancar el sitio')
    $null=$PSCmdlet.ShouldProcess('IIS Site LCGroup-Web','Arrancar el sitio')
    if(-not $DemoMode){$null=$PSCmdlet.ShouldProcess('Windows Firewall','Crear, si falta, la regla LCGroup HTTPS para TCP 443')}
    return
}

Import-Module ServerManager -ErrorAction Stop
$featureResult=Install-WindowsFeature -Name $features -ErrorAction Stop
if(-not $featureResult.Success){throw 'Windows no pudo instalar o verificar todas las características requeridas de IIS.'}

Import-Module WebAdministration -ErrorAction Stop

foreach($path in $paths){New-Item -ItemType Directory -Path $path -Force -ErrorAction Stop | Out-Null}

foreach($pool in 'LCGroup-Web','LCGroup-API'){
    if(-not(Test-Path "IIS:\AppPools\$pool")){New-WebAppPool -Name $pool -ErrorAction Stop | Out-Null}
    # En ejecución real, el recurso ya existe antes de modificar sus propiedades.
    Set-ItemProperty "IIS:\AppPools\$pool" -Name managedRuntimeVersion -Value '' -ErrorAction Stop
    Set-ItemProperty "IIS:\AppPools\$pool" -Name processModel.identityType -Value ApplicationPoolIdentity -ErrorAction Stop
    Set-ItemProperty "IIS:\AppPools\$pool" -Name processModel.idleTimeout -Value ([TimeSpan]::Zero) -ErrorAction Stop
    Set-ItemProperty "IIS:\AppPools\$pool" -Name startMode -Value AlwaysRunning -ErrorAction Stop
}

if(-not(Test-Path 'IIS:\Sites\LCGroup-Web')){
    New-Website -Name 'LCGroup-Web' -PhysicalPath "$root\Web" -IPAddress '127.0.0.1' -Port $WebPort -ApplicationPool 'LCGroup-Web' -ErrorAction Stop | Out-Null
}
Set-ItemProperty 'IIS:\Sites\LCGroup-Web' -Name physicalPath -Value "$root\Web" -ErrorAction Stop
Set-ItemProperty 'IIS:\Sites\LCGroup-Web' -Name applicationPool -Value 'LCGroup-Web' -ErrorAction Stop

if($DemoMode){
    $expectedWeb=@("http|127.0.0.1:${WebPort}:")
    if(-not(Test-BindingsEqual 'LCGroup-Web' $expectedWeb)){
        Reset-SiteBindings 'LCGroup-Web'
        New-WebBinding -Name 'LCGroup-Web' -Protocol http -IPAddress '127.0.0.1' -Port $WebPort -ErrorAction Stop
    }
    # Default Web Site no se consulta, detiene ni modifica en modo demo.
}
else{
    $expectedWeb=@("http|*:80:$HostName","https|*:443:$HostName")
    if(-not(Test-BindingsEqual 'LCGroup-Web' $expectedWeb)){
        Reset-SiteBindings 'LCGroup-Web'
        New-WebBinding -Name 'LCGroup-Web' -Protocol http -IPAddress '*' -Port 80 -HostHeader $HostName -ErrorAction Stop
        New-WebBinding -Name 'LCGroup-Web' -Protocol https -IPAddress '*' -Port 443 -HostHeader $HostName -SslFlags 1 -ErrorAction Stop
    }
    $httpsBinding=Get-WebBinding -Name 'LCGroup-Web' -Protocol https -ErrorAction Stop
    $httpsBinding.AddSslCertificate($certificate.Thumbprint,'My')
    if(Test-Path 'IIS:\Sites\Default Web Site'){
        $defaultSite=Get-Website -Name 'Default Web Site' -ErrorAction Stop
        if($defaultSite.State -ne 'Stopped'){Stop-Website -Name 'Default Web Site' -ErrorAction Stop}
    }
}

if(-not(Test-Path 'IIS:\Sites\LCGroup-API')){
    New-Website -Name 'LCGroup-API' -PhysicalPath "$root\API" -IPAddress '127.0.0.1' -Port $ApiPort -ApplicationPool 'LCGroup-API' -ErrorAction Stop | Out-Null
}
Set-ItemProperty 'IIS:\Sites\LCGroup-API' -Name physicalPath -Value "$root\API" -ErrorAction Stop
Set-ItemProperty 'IIS:\Sites\LCGroup-API' -Name applicationPool -Value 'LCGroup-API' -ErrorAction Stop
$expectedApi=@("http|127.0.0.1:${ApiPort}:")
if(-not(Test-BindingsEqual 'LCGroup-API' $expectedApi)){
    Reset-SiteBindings 'LCGroup-API'
    New-WebBinding -Name 'LCGroup-API' -Protocol http -IPAddress '127.0.0.1' -Port $ApiPort -ErrorAction Stop
}

Invoke-CheckedNative $appcmd @(
    'set','config','-section:system.webServer/proxy','/enabled:true','/preserveHostHeader:true',
    '/reverseRewriteHostInResponseHeaders:false','/responseBufferLimit:0','/timeout:00:10:00','/commit:apphost'
) 'Configurar ARR'

$allowedVariables=& $appcmd list config 'LCGroup-Web' '-section:system.webServer/rewrite/allowedServerVariables'
if($LASTEXITCODE -ne 0){throw 'No se pudo consultar allowedServerVariables de LCGroup-Web.'}
foreach($variable in 'HTTP_X_FORWARDED_PROTO','HTTP_X_FORWARDED_HOST'){
    if(($allowedVariables -join "`n") -notmatch [regex]::Escape($variable)){
        Invoke-CheckedNative $appcmd @(
            'set','config','LCGroup-Web','-section:system.webServer/rewrite/allowedServerVariables',
            "/+[name='$variable']",'/commit:apphost'
        ) "Permitir $variable"
    }
}

foreach($acl in @(
    @("$root\Web",'IIS APPPOOL\LCGroup-Web:(OI)(CI)RX'),
    @("$root\API",'IIS APPPOOL\LCGroup-API:(OI)(CI)RX'),
    @("$root\Data\Documents",'IIS APPPOOL\LCGroup-API:(OI)(CI)M'),
    @("$root\Logs\API",'IIS APPPOOL\LCGroup-API:(OI)(CI)M'),
    @("$root\Backups\Database","${SqlServiceIdentity}:(OI)(CI)M"),
    @("$root\Backups\TransactionLogs","${SqlServiceIdentity}:(OI)(CI)M")
)){
    Invoke-CheckedNative 'icacls.exe' @($acl[0],'/grant',$acl[1],'/T') "Configurar ACL de $($acl[0])"
}

Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter "system.applicationHost/sites/site[@name='LCGroup-API']/application[@path='/']" -Name preloadEnabled -Value $true -ErrorAction Stop
if((Get-Website -Name 'LCGroup-API' -ErrorAction Stop).State -ne 'Started'){Start-Website -Name 'LCGroup-API' -ErrorAction Stop}
if((Get-Website -Name 'LCGroup-Web' -ErrorAction Stop).State -ne 'Started'){Start-Website -Name 'LCGroup-Web' -ErrorAction Stop}

if(-not $DemoMode -and -not(Get-NetFirewallRule -DisplayName 'LCGroup HTTPS' -ErrorAction SilentlyContinue)){
    New-NetFirewallRule -DisplayName 'LCGroup HTTPS' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 443 -Profile Domain,Private -ErrorAction Stop | Out-Null
}

if($DemoMode){
    Write-Host "IIS preparado en modo demo: React solo en http://127.0.0.1:$WebPort y API solo en http://127.0.0.1:$ApiPort. Default Web Site no fue modificado." -ForegroundColor Green
}
else{
    Write-Host "IIS preparado para https://$HostName. El API solo escucha en 127.0.0.1:$ApiPort." -ForegroundColor Green
}
