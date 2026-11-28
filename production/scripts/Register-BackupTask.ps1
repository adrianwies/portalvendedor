[CmdletBinding()]
param([Parameter(Mandatory)][string]$TaskUser,[string]$At='02:00',[Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$ServerInstance,[string]$Database='LCGroup')
$ErrorActionPreference='Stop'
& sqlcmd -S $ServerInstance -d master -E -C -b -Q "IF DATABASEPROPERTYEX(N'$Database',N'Recovery')<>N'FULL' THROW 51030,'La base no esta en FULL.',1; IF NOT EXISTS(SELECT 1 FROM msdb.dbo.backupset WHERE database_name=N'$Database' AND type='D') THROW 51031,'Ejecute y verifique primero Backup-LCGroup.ps1 -Mode Full.',1;"
if($LASTEXITCODE -ne 0){throw 'No se registraron tareas: falta recuperación FULL o el respaldo completo inicial.'}
$credential=Get-Credential -UserName $TaskUser -Message 'Cuenta dedicada LCGroupBackup (con derecho Log on as a batch job)'
$action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy AllSigned -File `"C:\LCGroup\Tools\Backup-LCGroup.ps1`" -Mode Full -ServerInstance `"$ServerInstance`" -Database `"$Database`""
$trigger=New-ScheduledTaskTrigger -Daily -At $At
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 4)
Register-ScheduledTask -TaskName 'LCGroup-Daily-Backup' -Action $action -Trigger $trigger -Settings $settings -User $credential.UserName -Password ([System.Net.NetworkCredential]::new('', $credential.Password).Password) -RunLevel Highest -Force
$logAction=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy AllSigned -File `"C:\LCGroup\Tools\Backup-LCGroup.ps1`" -Mode Log -ServerInstance `"$ServerInstance`" -Database `"$Database`""
$logTrigger=New-ScheduledTaskTrigger -Daily -At '00:05'
$logTrigger.Repetition.Interval='PT15M'; $logTrigger.Repetition.Duration='P1D'
Register-ScheduledTask -TaskName 'LCGroup-TransactionLog-Backup' -Action $logAction -Trigger $logTrigger -Settings $settings -User $credential.UserName -Password ([System.Net.NetworkCredential]::new('', $credential.Password).Password) -RunLevel Highest -Force
Write-Host 'Conceda a esta cuenta db_backupoperator en SQL y Modify sobre C:\LCGroup\Backups y Documents.'
