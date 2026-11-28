[CmdletBinding()]
param([Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$ServerInstance,[string]$Database='LCGroup')
$ErrorActionPreference='Stop'
$failures=New-Object System.Collections.Generic.List[string]
if((Get-CimInstance Win32_OperatingSystem).Caption -notmatch 'Windows Server 2022'){$failures.Add('El sistema operativo no es Windows Server 2022.')}
if(-not(Get-WindowsFeature Web-Server).Installed){$failures.Add('IIS Web-Server no está instalado.')}
if(-not(Test-Path 'C:\Program Files\IIS\Application Request Routing\requestRouter.dll')){$failures.Add('Falta IIS Application Request Routing 3.0.')}
if(-not(Test-Path "$env:windir\System32\inetsrv\rewrite.dll")){$failures.Add('Falta IIS URL Rewrite 2.1.')}
$dotnet = Get-Command dotnet -ErrorAction SilentlyContinue
if(-not $dotnet){
  $failures.Add('No se encontró el comando dotnet; no se pudo validar ASP.NET Core Runtime 10.')
}
else{
  $runtimes = & $dotnet.Source --list-runtimes 2>$null
  if($LASTEXITCODE -ne 0 -or -not ($runtimes -match '^Microsoft\.AspNetCore\.App\s+10\.\d+\.\d+\s+\[')){
    $failures.Add('No se detectó ASP.NET Core Runtime 10.')
  }
}
$aspNetCoreModule = 'C:\Program Files\IIS\Asp.Net Core Module\V2\aspnetcorev2.dll'
if(-not(Test-Path -LiteralPath $aspNetCoreModule -PathType Leaf)){$failures.Add('No se detectó ASP.NET Core Hosting Bundle 10 (módulo ASP.NET Core Module V2 para IIS).')}
if(-not(Get-Command sqlcmd -ErrorAction SilentlyContinue)){$failures.Add('No se encontró sqlcmd.')}
else{
  & sqlcmd -S $ServerInstance -d master -E -C -b -Q "IF DB_ID(N'$Database') IS NULL THROW 51040,'No existe la base LCGroup.',1; SELECT @@SERVERNAME ServerName,SERVERPROPERTY('Edition') Edition,SERVERPROPERTY('ProductVersion') ProductVersion,DATABASEPROPERTYEX(N'$Database','Recovery') RecoveryModel;"
  if($LASTEXITCODE -ne 0){$failures.Add("No se pudo validar $ServerInstance/$Database.")}
}
if($failures.Count){$failures|ForEach-Object{Write-Error $_};throw "Fallaron $($failures.Count) prerrequisitos."}
Write-Host 'Prerrequisitos básicos verificados correctamente.' -ForegroundColor Green
