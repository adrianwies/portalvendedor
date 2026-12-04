[CmdletBinding()]param([Parameter(Mandatory=$true)][string]$ConfigurationPath)
. (Join-Path $PSScriptRoot 'Backup.Common.ps1')
$c=Get-AiryBackupConfiguration $ConfigurationPath
if(-not(Get-Command sqlcmd -ErrorAction SilentlyContinue)){throw 'sqlcmd no está instalado.'}
Assert-AiryDatabase $c
$versionFile=[IO.Path]::GetTempFileName()
try{& sqlcmd -S ([string]$c.ServerInstance) -d master -E -b -W -h -1 -Q "SET NOCOUNT ON;SELECT CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(50))+'|'+CAST(SERVERPROPERTY('Edition') AS nvarchar(100));" -o $versionFile;if($LASTEXITCODE-ne 0){throw 'No se pudo consultar SQL Server.'};$sqlVersion=(Get-Content $versionFile|Select-Object -First 1).Trim()}finally{Remove-Item $versionFile -Force -ErrorAction SilentlyContinue}
$root=[IO.Path]::GetPathRoot([string]$c.StoragePath);if(-not(Test-Path $root)){throw "No existe la unidad configurada: $root"}
$drive=Get-PSDrive -Name $root.Substring(0,1);$free=[math]::Round($drive.Free/1GB,2);if($free-lt[int]$c.MinimumFreeSpaceGB){throw "Espacio insuficiente: $free GB."}
[pscustomobject]@{Valid=$true;Database=$c.AllowedDatabase;SqlServer=$sqlVersion;FreeSpaceGB=$free;StoragePath=$c.StoragePath;PowerShell=$PSVersionTable.PSVersion.ToString()}
