[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string]$PublicOrigin,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$SqlConnection,
    [string]$DocumentRoot = 'C:\LCGroup\Data\Documents',
    [Parameter(Mandatory)][string]$VapidSubject,
    [Parameter(Mandatory)][string]$VapidPublicKey,
    [Parameter(Mandatory)][SecureString]$VapidPrivateKey
)
$ErrorActionPreference = 'Stop'
$origin=$null
if(-not[Uri]::TryCreate($PublicOrigin,[UriKind]::Absolute,[ref]$origin) -or
   $origin.Scheme -ne 'https' -or
   -not[string]::IsNullOrEmpty($origin.UserInfo) -or
   $origin.AbsolutePath -ne '/' -or
   -not[string]::IsNullOrEmpty($origin.Query) -or
   -not[string]::IsNullOrEmpty($origin.Fragment)){
    throw 'PublicOrigin debe ser un origen HTTPS absoluto, sin ruta, consulta, fragmento ni credenciales.'
}
$privateKey = [System.Net.NetworkCredential]::new('', $VapidPrivateKey).Password
$values = [ordered]@{
    ASPNETCORE_ENVIRONMENT = 'Production'
    # Program.cs configura proxies confiables explícitamente; no habilitar el middleware automático permisivo.
    ASPNETCORE_FORWARDEDHEADERS_ENABLED = 'false'
    ConnectionStrings__SqlServer = $SqlConnection
    Database__CreateIfMissing = 'false'
    Documents__RootPath = $DocumentRoot
    Production__PublicOrigin = $origin.GetLeftPart([UriPartial]::Authority)
    WebPush__VapidSubject = $VapidSubject
    WebPush__VapidPublicKey = $VapidPublicKey
    WebPush__VapidPrivateKey = $privateKey
}
if ($PSCmdlet.ShouldProcess('Machine environment', 'Set LC Group production variables')) {
    foreach ($item in $values.GetEnumerator()) {
        [Environment]::SetEnvironmentVariable($item.Key, $item.Value, 'Machine')
    }
    # Host Filtering se deja neutro y la API valida el host reenviado después de
    # aceptar X-Forwarded-Host exclusivamente desde ARR en loopback.
    [Environment]::SetEnvironmentVariable('AllowedHosts', $null, 'Machine')
    [Environment]::SetEnvironmentVariable('AllowedHosts', $null, 'User')
    Remove-Item Env:AllowedHosts -ErrorAction SilentlyContinue
    Write-Host 'Variables instaladas. Recicle WAS o reinicie el servidor antes de iniciar el sitio.'
}
