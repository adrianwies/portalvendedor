[CmdletBinding(SupportsShouldProcess=$true,ConfirmImpact='High')]param([Parameter(Mandatory=$true)][string]$ConfigurationPath,[Parameter(Mandatory=$true)][datetime]$RestorePoint,[Parameter(Mandatory=$true)][ValidatePattern('^RESTAURAR AIRY$')][string]$Confirmation)
. (Join-Path $PSScriptRoot 'Backup.Common.ps1');Import-Module (Join-Path $PSScriptRoot 'RecoveryPlanner.psm1') -Force
$c=Get-AiryBackupConfiguration $ConfigurationPath;Assert-AiryBackupEnabled $c -Restore;Assert-AiryDatabase $c;$p=Initialize-AiryBackupFolders $c
if([string]::IsNullOrWhiteSpace([string]$c.RestoreStagingPath)-or-not[IO.Path]::IsPathRooted([string]$c.RestoreStagingPath)){throw 'RestoreStagingPath debe ser una ruta absoluta configurada.'}
$manifests=@(Get-ChildItem -LiteralPath $p.Manifests -Filter '*.json'|ForEach-Object{Get-Content $_.FullName -Raw|ConvertFrom-Json});$plan=Get-AiryRecoveryPlan -Manifests $manifests -RestorePoint $RestorePoint.ToUniversalTime()
foreach($entry in $plan.Files){$file=Join-Path ([string]$c.StoragePath) ([string]$entry.relativePath);if(-not(Test-Path -LiteralPath $file -PathType Leaf)){throw "Falta un archivo de la cadena: $($entry.relativePath)"};& (Join-Path $PSScriptRoot 'Test-BackupIntegrity.ps1') -ConfigurationPath $ConfigurationPath -BackupFile $file}
if(-not$PSCmdlet.ShouldProcess(([string]$c.AllowedDatabase),"Restaurar Airy hasta $($RestorePoint.ToString('o'))")){return $plan}
$mutex=New-Object Threading.Mutex($false,'Global\AiryBackupOperation');if(-not$mutex.WaitOne(0)){throw 'Existe otra operación de respaldo o restauración en curso.'}
$lock=Join-Path $p.Control 'maintenance.lock';$auditId=[guid]::NewGuid().ToString('N');$audit=Join-Path $p.Logs ("restore-$auditId.json");$stageDb=([string]$c.AllowedDatabase)+'_Restore_'+$auditId.Substring(0,8);$safetyDb=([string]$c.AllowedDatabase)+'_Before_'+$auditId.Substring(0,8);$switched=$false
try{
 @{operation='Restore';id=$auditId;state='Validating';requestedPoint=$RestorePoint.ToUniversalTime().ToString('o');startedAt=(Get-Date).ToUniversalTime().ToString('o')}|ConvertTo-Json|Set-Content $audit -Encoding UTF8
 New-Item -ItemType File -Path $lock -Force|Out-Null
 if([bool]$c.PreventiveBackupBeforeRestore){& (Join-Path $PSScriptRoot 'Invoke-Backup.ps1') -ConfigurationPath $ConfigurationPath -Mode Full -Origin Preventive -InternalNoMutex}
 $fullPath=Join-Path ([string]$c.StoragePath) ([string]$plan.Full.relativePath);$safeFull=$fullPath.Replace("'","''");$fileRows=Invoke-AirySqlCapture $c "RESTORE FILELISTONLY FROM DISK=N'$safeFull';"
 $move=@();New-Item -ItemType Directory -Path ([string]$c.RestoreStagingPath) -Force|Out-Null;$index=0
 foreach($row in $fileRows){$columns=$row.Split('|');if($columns.Count-lt3){continue};$logical=$columns[0].Trim().Replace("'","''");$type=$columns[2].Trim();$ext=if($type-eq'L'){'.ldf'}else{'.mdf'};$target=Join-Path ([string]$c.RestoreStagingPath) ("$stageDb-$index$ext");$move+=("MOVE N'{0}' TO N'{1}'"-f$logical,$target.Replace("'","''"));$index++}
 if($move.Count-eq0){throw 'No se pudieron determinar los archivos lógicos del respaldo completo.'}
 Invoke-AirySql $c ("RESTORE DATABASE [{0}] FROM DISK=N'{1}' WITH {2},NORECOVERY,CHECKSUM;"-f$stageDb.Replace(']',']]'),$safeFull,($move-join','))
 if($null-ne$plan.Differential){$diff=(Join-Path ([string]$c.StoragePath) ([string]$plan.Differential.relativePath)).Replace("'","''");Invoke-AirySql $c "RESTORE DATABASE [$stageDb] FROM DISK=N'$diff' WITH NORECOVERY,CHECKSUM;"}
 for($i=0;$i-lt$plan.Logs.Count;$i++){$log=(Join-Path ([string]$c.StoragePath) ([string]$plan.Logs[$i].relativePath)).Replace("'","''");$last=$i-eq($plan.Logs.Count-1);$recovery=if($last){"STOPAT=N'$($RestorePoint.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fff'))',RECOVERY"}else{'NORECOVERY'};Invoke-AirySql $c "RESTORE LOG [$stageDb] FROM DISK=N'$log' WITH $recovery,CHECKSUM;"}
 if($plan.Logs.Count-eq0){Invoke-AirySql $c "RESTORE DATABASE [$stageDb] WITH RECOVERY;"}
 Invoke-AirySql $c "DBCC CHECKDB([$stageDb]) WITH NO_INFOMSGS,ALL_ERRORMSGS;"
 Import-Module WebAdministration -ErrorAction Stop;Stop-WebAppPool ([string]$c.ApiAppPool);Stop-WebAppPool ([string]$c.WebAppPool)
 $main=([string]$c.AllowedDatabase).Replace(']',']]');Invoke-AirySql $c "ALTER DATABASE [$main] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;ALTER DATABASE [$main] MODIFY NAME=[$safetyDb];ALTER DATABASE [$stageDb] MODIFY NAME=[$main];ALTER DATABASE [$main] SET MULTI_USER;";$switched=$true
 Invoke-AirySql $c "DBCC CHECKDB([$main]) WITH NO_INFOMSGS,ALL_ERRORMSGS;"
 Start-WebAppPool ([string]$c.ApiAppPool);Start-WebAppPool ([string]$c.WebAppPool);Remove-Item $lock -Force
 @{operation='Restore';id=$auditId;state='Succeeded';requestedPoint=$RestorePoint.ToUniversalTime().ToString('o');safetyDatabase=$safetyDb;completedAt=(Get-Date).ToUniversalTime().ToString('o')}|ConvertTo-Json|Set-Content $audit -Encoding UTF8
}catch{
 $failure=$_.Exception.Message
 if($switched){try{$main=([string]$c.AllowedDatabase).Replace(']',']]');Invoke-AirySql $c "ALTER DATABASE [$main] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;ALTER DATABASE [$main] MODIFY NAME=[$stageDb];ALTER DATABASE [$safetyDb] MODIFY NAME=[$main];ALTER DATABASE [$main] SET MULTI_USER;"}catch{$failure+=' | Falló la reversión automática: '+$_.Exception.Message}}
 @{operation='Restore';id=$auditId;state='Failed';error=$failure;maintenanceLockRetained=$true;completedAt=(Get-Date).ToUniversalTime().ToString('o')}|ConvertTo-Json|Set-Content $audit -Encoding UTF8
 throw
}finally{$mutex.ReleaseMutex();$mutex.Dispose()}
