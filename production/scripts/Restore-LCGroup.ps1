[CmdletBinding(SupportsShouldProcess,ConfirmImpact='High')]
param(
    [Parameter(Mandatory)][ValidateScript({Test-Path $_ -PathType Leaf})][string]$DatabaseBackup,
    [Parameter(Mandatory)][ValidateScript({Test-Path $_ -PathType Container})][string]$DocumentsSnapshot,
    [string[]]$TransactionLogBackups=@(),
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$ServerInstance,[string]$Database='LCGroup'
)
$ErrorActionPreference='Stop'
Import-Module WebAdministration
if (-not $PSCmdlet.ShouldProcess("$Database and C:\LCGroup\Data\Documents",'Restore backup; current data will be replaced')) { return }
Stop-WebAppPool 'LCGroup-API'; Stop-WebAppPool 'LCGroup-Web'
$restoreSucceeded=$false
try {
    $bak=(Resolve-Path $DatabaseBackup).Path.Replace("'","''")
    $recovery=if($TransactionLogBackups.Count -gt 0){'NORECOVERY'}else{'RECOVERY'}
    & sqlcmd -S $ServerInstance -d master -E -C -b -Q "IF DB_ID(N'$Database') IS NOT NULL ALTER DATABASE [$Database] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; RESTORE DATABASE [$Database] FROM DISK=N'$bak' WITH REPLACE, $recovery, CHECKSUM;"
    if ($LASTEXITCODE -ne 0) { throw 'Fallo la restauracion SQL.' }
    for($index=0;$index -lt $TransactionLogBackups.Count;$index++){
      $log=(Resolve-Path $TransactionLogBackups[$index]).Path.Replace("'","''")
      $logRecovery=if($index -eq $TransactionLogBackups.Count-1){'RECOVERY'}else{'NORECOVERY'}
      & sqlcmd -S $ServerInstance -d master -E -C -b -Q "RESTORE LOG [$Database] FROM DISK=N'$log' WITH $logRecovery, CHECKSUM;"
      if($LASTEXITCODE -ne 0){throw "Fallo la restauracion del log $log"}
    }
    & sqlcmd -S $ServerInstance -d master -E -C -b -Q "ALTER DATABASE [$Database] SET MULTI_USER;"
    & robocopy (Resolve-Path $DocumentsSnapshot).Path 'C:\LCGroup\Data\Documents' /MIR /COPY:DAT /DCOPY:DAT /R:2 /W:3
    if ($LASTEXITCODE -ge 8) { throw "Fallo la restauracion documental: $LASTEXITCODE" }
    $restoreSucceeded=$true
} finally {
    if($restoreSucceeded){Start-WebAppPool 'LCGroup-API';Start-WebAppPool 'LCGroup-Web'}
    else{Write-Warning 'La restauración no terminó. Los App Pools permanecen detenidos; revise el estado de SQL y documentos antes de iniciarlos.'}
}
