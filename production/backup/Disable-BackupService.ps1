[CmdletBinding(SupportsShouldProcess=$true)]param()
foreach($task in 'Airy-Backup-Full','Airy-Backup-Differential','Airy-Backup-Log','Airy-Backup-Requests','Airy-Backup-Retention'){if(Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue){if($PSCmdlet.ShouldProcess($task,'Deshabilitar tarea')){Disable-ScheduledTask -TaskName $task|Out-Null}}}
