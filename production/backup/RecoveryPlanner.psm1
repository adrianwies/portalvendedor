Set-StrictMode -Version Latest

function ConvertTo-AiryLsn([object]$Value){
 if($null-eq$Value-or[string]::IsNullOrWhiteSpace([string]$Value)){return [decimal]0}
 return [decimal]::Parse(([string]$Value),[Globalization.CultureInfo]::InvariantCulture)
}
function Test-AirySameLsn([object]$Left,[object]$Right){return (ConvertTo-AiryLsn $Left)-eq(ConvertTo-AiryLsn $Right)}
function Get-AiryRecoveryPlan {
 [CmdletBinding()]param([Parameter(Mandatory=$true)][object[]]$Manifests,[Parameter(Mandatory=$true)][datetime]$RestorePoint)
 $valid=@($Manifests|Where-Object{$_.status-eq'Succeeded'-and-not[string]::IsNullOrWhiteSpace([string]$_.relativePath)})
 $full=@($valid|Where-Object{$_.type-eq'FULL'-and-not[bool]$_.isCopyOnly-and[datetime]$_.backupFinishAt-le$RestorePoint}|Sort-Object{[datetime]$_.backupFinishAt}-Descending|Select-Object -First 1)
 if($full.Count-eq 0){throw 'No existe un respaldo completo base anterior al punto solicitado.'};$base=$full[0]
 $diff=@($valid|Where-Object{$_.type-eq'DIFFERENTIAL'-and[datetime]$_.backupFinishAt-le$RestorePoint-and(Test-AirySameLsn $_.databaseBackupLsn $base.checkpointLsn)}|Sort-Object{[datetime]$_.backupFinishAt}-Descending|Select-Object -First 1)
 $selected=@($base);$current=ConvertTo-AiryLsn $base.lastLsn;$fork=[string]$base.recoveryForkId
 if($diff.Count){$selected+=@($diff[0]);$current=ConvertTo-AiryLsn $diff[0].lastLsn}
 if([datetime]$selected[$selected.Count-1].backupFinishAt-lt$RestorePoint){
  $logs=@($valid|Where-Object{$_.type-eq'LOG'-and([string]$_.recoveryForkId-eq$fork)-and[datetime]$_.backupStartAt-le$RestorePoint}|Sort-Object{ConvertTo-AiryLsn $_.firstLsn},{[datetime]$_.backupFinishAt})
  $covered=$false
  foreach($log in $logs){$first=ConvertTo-AiryLsn $log.firstLsn;$last=ConvertTo-AiryLsn $log.lastLsn;if($last-le$current){continue};if($first-gt$current){throw "Cadena de transacciones incompleta antes de $($log.relativePath)."};$selected+=@($log);$current=$last;if([datetime]$log.backupFinishAt-ge$RestorePoint){$covered=$true;break}}
  if(-not$covered){throw 'Los registros disponibles no alcanzan el punto de recuperación solicitado.'}
 }
 [pscustomobject]@{RestorePoint=$RestorePoint.ToUniversalTime();Full=$base;Differential=if($diff.Count){$diff[0]}else{$null};Logs=@($selected|Where-Object type -eq 'LOG');Files=@($selected);RecoveryForkId=$fork}
}
function Get-AiryRetentionPlan {
 [CmdletBinding()]param([Parameter(Mandatory=$true)][object[]]$Manifests,[Parameter(Mandatory=$true)][datetime]$Cutoff)
 $valid=@($Manifests|Where-Object{$_.status-eq'Succeeded'-and-not[string]::IsNullOrWhiteSpace([string]$_.relativePath)})
 $anchor=@($valid|Where-Object{$_.type-eq'FULL'-and-not[bool]$_.isCopyOnly-and[datetime]$_.backupFinishAt-le$Cutoff}|Sort-Object{[datetime]$_.backupFinishAt}-Descending|Select-Object -First 1)
 if($anchor.Count-eq 0){return [pscustomobject]@{Anchor=$null;Keep=$valid;Delete=@();Reason='No existe una cadena completa anterior al límite; no se elimina nada.'}}
 $anchorTime=[datetime]$anchor[0].backupFinishAt;$keep=@($valid|Where-Object{[datetime]$_.backupFinishAt-ge$anchorTime});$delete=@($valid|Where-Object{[datetime]$_.backupFinishAt-lt$anchorTime})
 [pscustomobject]@{Anchor=$anchor[0];Keep=$keep;Delete=$delete;Reason='Se conserva el FULL ancla y toda su cadena posterior.'}
}
Export-ModuleMember -Function Get-AiryRecoveryPlan,Get-AiryRetentionPlan,ConvertTo-AiryLsn
