[CmdletBinding()]
param([ValidateSet('Full','Log')][string]$Mode='Full',[Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$ServerInstance,[string]$Database='LCGroup',[int]$RetentionDays=30)
$ErrorActionPreference='Stop'; Set-StrictMode -Version Latest
$root='C:\LCGroup\Backups'; $stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
$dbDir="$root\Database"; $transactionDir="$root\TransactionLogs"; $docDir="$root\Documents\$stamp"; $logDir="$root\Logs"
New-Item -ItemType Directory -Path $dbDir,$transactionDir,$logDir -Force | Out-Null
& sqlcmd -S $ServerInstance -d master -E -C -b -Q "IF DATABASEPROPERTYEX(N'$Database',N'Recovery')<>N'FULL' THROW 51070,'La base no esta en recuperación FULL.',1;"
if($LASTEXITCODE -ne 0){throw 'La validación de recuperación FULL falló.'}
if($Mode -eq 'Log'){
  & sqlcmd -S $ServerInstance -d master -E -C -b -Q "IF NOT EXISTS(SELECT 1 FROM msdb.dbo.backupset WHERE database_name=N'$Database' AND type='D') THROW 51071,'No existe un backup completo inicial.',1;"
  if($LASTEXITCODE -ne 0){throw 'No se puede iniciar el backup de log sin un backup completo inicial.'}
}
$bak=if($Mode -eq 'Full'){"$dbDir\$Database-$stamp.bak"}else{"$transactionDir\$Database-$stamp.trn"}
$escaped=$bak.Replace("'","''")
if($Mode -eq 'Full'){$backupSql="BACKUP DATABASE [$Database] TO DISK=N'$escaped' WITH CHECKSUM, INIT, STATS=10;"}else{$backupSql="BACKUP LOG [$Database] TO DISK=N'$escaped' WITH CHECKSUM, INIT, STATS=10;"}
& sqlcmd -S $ServerInstance -d master -E -C -b -Q "$backupSql RESTORE VERIFYONLY FROM DISK=N'$escaped' WITH CHECKSUM;"
if ($LASTEXITCODE -ne 0) { throw 'Fallo el respaldo o su verificacion SQL.' }
if($Mode -eq 'Full'){
  New-Item -ItemType Directory -Path $docDir -Force | Out-Null
  & robocopy 'C:\LCGroup\Data\Documents' $docDir /MIR /COPY:DAT /DCOPY:DAT /R:2 /W:3 /NFL /NDL /NP
  if ($LASTEXITCODE -ge 8) { throw "Robocopy fallo con codigo $LASTEXITCODE" }
}
$cutoff=(Get-Date).AddDays(-$RetentionDays)
Get-ChildItem $dbDir -Filter '*.bak' -File | Where-Object LastWriteTime -lt $cutoff | Remove-Item -Force
Get-ChildItem $transactionDir -Filter '*.trn' -File | Where-Object LastWriteTime -lt $cutoff | Remove-Item -Force
if(Test-Path "$root\Documents"){Get-ChildItem "$root\Documents" -Directory | Where-Object LastWriteTime -lt $cutoff | Remove-Item -Recurse -Force}
$documentResult=if($Mode -eq 'Full'){$docDir}else{'N/A'}
"$(Get-Date -Format o) OK Mode=$Mode SQL=$bak Documents=$documentResult" | Add-Content "$logDir\backup.log"
