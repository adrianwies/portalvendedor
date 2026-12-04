Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
function Get-AiryBackupConfiguration {
 param([Parameter(Mandatory=$true)][string]$ConfigurationPath)
 $resolved=(Resolve-Path -LiteralPath $ConfigurationPath).Path
 $config=Get-Content -LiteralPath $resolved -Raw | ConvertFrom-Json
 foreach($name in @('ServerInstance','AllowedDatabase','StoragePath')){if([string]::IsNullOrWhiteSpace([string]$config.$name)){throw "Falta $name en la configuración."}}
 if(([string]$config.AllowedDatabase).ToUpperInvariant() -in @('MGSA','LCGROUP')){throw 'MGSA/LCGROUP está explícitamente excluida del módulo de respaldo.'}
 if([string]$config.Environment-ne'Production'){throw 'Los scripts operativos solo admiten Environment=Production.'}
 if(-not[IO.Path]::IsPathRooted([string]$config.StoragePath)){throw 'StoragePath debe ser una ruta absoluta.'}
 if([int]$config.RetentionDays -lt 7 -or [int]$config.MinimumFreeSpaceGB -lt 1){throw 'La política configurada no es segura.'}
 return $config
}
function Assert-AiryBackupEnabled {
 param($Configuration,[switch]$Restore)
 if(-not[bool]$Configuration.Enabled){throw 'El módulo de respaldos está deshabilitado.'}
 if($Restore -and -not[bool]$Configuration.AllowRestore){throw 'La restauración no fue habilitada explícitamente.'}
}
function Invoke-AirySql {
 param($Configuration,[Parameter(Mandatory=$true)][string]$Query,[string]$Database='master')
 & sqlcmd -S ([string]$Configuration.ServerInstance) -d $Database -E -b -r 1 -Q $Query
 if($LASTEXITCODE -ne 0){throw "sqlcmd finalizó con código $LASTEXITCODE."}
}
function Invoke-AirySqlCapture {
 param($Configuration,[Parameter(Mandatory=$true)][string]$Query,[string]$Database='master',[string]$Separator='|')
 $output=& sqlcmd -S ([string]$Configuration.ServerInstance) -d $Database -E -b -r 1 -W -h -1 -y 0 -s $Separator -Q $Query
 if($LASTEXITCODE-ne 0){throw "sqlcmd finalizó con código $LASTEXITCODE."};return @($output|Where-Object{-not[string]::IsNullOrWhiteSpace($_)})
}
function Get-AiryBackupMetadata {
 param($Configuration,[Parameter(Mandatory=$true)][string]$PhysicalPath)
 $db=([string]$Configuration.AllowedDatabase).Replace("'","''");$path=$PhysicalPath.Replace("'","''")
 $json=(Invoke-AirySqlCapture $Configuration "SET NOCOUNT ON;SELECT TOP(1) CONVERT(nvarchar(50),b.database_backup_lsn) databaseBackupLsn,CONVERT(nvarchar(50),b.checkpoint_lsn) checkpointLsn,CONVERT(nvarchar(50),b.first_lsn) firstLsn,CONVERT(nvarchar(50),b.last_lsn) lastLsn,CONVERT(nvarchar(36),b.first_recovery_fork_guid) recoveryForkId,CONVERT(varchar(33),b.backup_start_date,127)+'Z' backupStartAt,CONVERT(varchar(33),b.backup_finish_date,127)+'Z' backupFinishAt,CONVERT(bit,b.is_copy_only) isCopyOnly FROM msdb.dbo.backupset b JOIN msdb.dbo.backupmediafamily m ON m.media_set_id=b.media_set_id WHERE b.database_name=N'$db' AND m.physical_device_name=N'$path' ORDER BY b.backup_set_id DESC FOR JSON PATH,WITHOUT_ARRAY_WRAPPER;")-join''
 if([string]::IsNullOrWhiteSpace($json)){throw 'SQL Server no devolvió metadatos LSN del respaldo.'};return $json|ConvertFrom-Json
}
function Assert-AiryDatabase {
 param($Configuration)
 $db=[string]$Configuration.AllowedDatabase; $escaped=$db.Replace("'","''")
 Invoke-AirySql $Configuration "IF DB_ID(N'$escaped') IS NULL THROW 51001,'La base Airy autorizada no existe',1; IF UPPER(N'$escaped') IN (N'MGSA',N'LCGROUP') THROW 51002,'Base externa no autorizada',1;"
}
function Get-AiryPaths {
 param($Configuration)
 $root=[IO.Path]::GetFullPath([string]$Configuration.StoragePath)
 return @{Root=$root;Control=(Join-Path $root 'Control');Pending=(Join-Path $root 'Requests\Pending');Processing=(Join-Path $root 'Requests\Processing');Completed=(Join-Path $root 'Requests\Completed');Manifests=(Join-Path $root 'Manifests');Logs=(Join-Path $root 'Logs');Preventive=(Join-Path $root 'Preventivos')}
}
function Initialize-AiryBackupFolders {
 param($Configuration)
 $p=Get-AiryPaths $Configuration
 foreach($path in $p.Values){New-Item -ItemType Directory -Path $path -Force | Out-Null}
 return $p
}
function Write-AiryManifest {
 param($Paths,$Manifest)
 $target=Join-Path $Paths.Manifests ($Manifest.id+'.json');$temporary=$target+'.tmp'
 $Manifest|ConvertTo-Json -Depth 8|Set-Content -LiteralPath $temporary -Encoding UTF8
 Move-Item -LiteralPath $temporary -Destination $target -Force
}
