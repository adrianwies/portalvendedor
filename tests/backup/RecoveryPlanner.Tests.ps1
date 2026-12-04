$ErrorActionPreference='Stop';Set-StrictMode -Version Latest
Import-Module (Join-Path $PSScriptRoot '..\..\production\backup\RecoveryPlanner.psm1') -Force
function Assert($Condition,[string]$Message){if(-not$Condition){throw "FAILED: $Message"}}
function Item($id,$type,$start,$finish,$first,$last,$dbLsn='100',$checkpoint='100',$copy=$false){[pscustomobject]@{id=$id;type=$type;status='Succeeded';relativePath="$id.test";backupStartAt=[datetime]$start;backupFinishAt=[datetime]$finish;firstLsn=$first;lastLsn=$last;databaseBackupLsn=$dbLsn;checkpointLsn=$checkpoint;recoveryForkId='fork-a';isCopyOnly=$copy}}
$items=@(
 (Item 'full-old' 'FULL' '2026-10-01T02:00:00Z' '2026-10-01T02:10:00Z' 90 100 '0' 100),
 (Item 'log-old' 'LOG' '2026-10-01T02:10:00Z' '2026-10-01T02:30:00Z' 100 120),
 (Item 'full' 'FULL' '2026-11-01T02:00:00Z' '2026-11-01T02:10:00Z' 190 200 '0' 200),
 (Item 'diff' 'DIFFERENTIAL' '2026-11-01T08:00:00Z' '2026-11-01T08:05:00Z' 200 240 200 0),
 (Item 'log1' 'LOG' '2026-11-01T08:05:00Z' '2026-11-01T08:30:00Z' 240 260),
 (Item 'log2' 'LOG' '2026-11-01T08:30:00Z' '2026-11-01T09:00:00Z' 260 280),
 (Item 'copy' 'FULL' '2026-11-01T08:45:00Z' '2026-11-01T08:50:00Z' 250 270 '0' 250 $true)
)
$plan=Get-AiryRecoveryPlan $items ([datetime]'2026-11-01T08:45:00Z')
Assert ($plan.Full.id-eq'full') 'debe ignorar COPY_ONLY como base diferencial';Assert ($plan.Differential.id-eq'diff') 'debe seleccionar diferencial compatible';Assert ($plan.Logs.Count-eq2) 'debe incluir logs hasta cubrir STOPAT';Assert ($plan.Logs[1].id-eq'log2') 'debe finalizar en el log que contiene el punto'
$broken=@($items|Where-Object id -ne 'log1');$failed=$false;try{Get-AiryRecoveryPlan $broken ([datetime]'2026-11-01T08:45:00Z')|Out-Null}catch{$failed=$true};Assert $failed 'debe rechazar una cadena LSN incompleta'
$retention=Get-AiryRetentionPlan $items ([datetime]'2026-11-01T00:00:00Z');Assert ($retention.Anchor.id-eq'full-old') 'debe conservar el último FULL anterior al límite';Assert (@($retention.Keep|Where-Object {$_.id-eq'log-old'}).Count-eq1) 'debe conservar dependencias posteriores al FULL ancla'
$onlyRecent=@($items|Where-Object{[datetime]$_.backupFinishAt-ge[datetime]'2026-11-01T00:00:00Z'});$safe=Get-AiryRetentionPlan $onlyRecent ([datetime]'2026-10-01T00:00:00Z');Assert ($safe.Delete.Count-eq0) 'sin FULL ancla no debe eliminar nada'
'RecoveryPlanner unit simulations: PASS'
