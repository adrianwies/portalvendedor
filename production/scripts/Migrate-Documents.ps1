[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$ServerInstance,
    [string]$Database='LCGroup',
    [string]$DocumentRoot='C:\LCGroup\Data\Documents',
    [switch]$ReleaseDatabaseBlobs
)
$ErrorActionPreference='Stop'; Set-StrictMode -Version Latest
if (-not (Get-Command sqlcmd -ErrorAction SilentlyContinue)) { throw 'sqlcmd no esta instalado.' }
New-Item -ItemType Directory -Path $DocumentRoot -Force | Out-Null

function Export-LegacyDocument([string]$table,[string]$idColumn,[string]$blobColumn,[string]$nameColumn,[string]$kind,[string]$extensionFallback) {
    $query="SET NOCOUNT ON; SELECT CONVERT(varchar(36),[$idColumn]), CONVERT(varchar(36),OrderId), ISNULL([$nameColumn],''), CONVERT(varchar(max),[$blobColumn],2) FROM dbo.[$table] WHERE StoragePath IS NULL AND [$blobColumn] IS NOT NULL;"
    $rows=& sqlcmd -S $ServerInstance -d $Database -E -C -h -1 -W -y 0 -s '|' -Q $query
    if ($LASTEXITCODE -ne 0) { throw "No se pudo leer $table" }
    foreach ($line in $rows) {
        if ([string]::IsNullOrWhiteSpace($line) -or $line -notmatch '\|') { continue }
        $parts=$line.Split('|',4); $id=$parts[0].Trim(); $orderId=$parts[1].Trim(); $fileName=$parts[2].Trim(); $hex=$parts[3].Trim()
        $ext=[IO.Path]::GetExtension($fileName); if ([string]::IsNullOrWhiteSpace($ext)) { $ext=$extensionFallback }
        $relative="$kind\legacy\$orderId\$id$ext"; $absolute=Join-Path $DocumentRoot $relative
        if ($PSCmdlet.ShouldProcess("$table/$id -> $relative", 'Export SQL blob and update reference')) {
            New-Item -ItemType Directory -Path ([IO.Path]::GetDirectoryName($absolute)) -Force | Out-Null
            $bytes=[System.Runtime.Remoting.Metadata.W3cXsd2001.SoapHexBinary]::Parse($hex).Value; [IO.File]::WriteAllBytes("$absolute.uploading",$bytes)
            Move-Item "$absolute.uploading" $absolute -Force
            $escaped=$relative.Replace("'","''")
            $update="UPDATE dbo.[$table] SET StoragePath=N'$escaped' WHERE [$idColumn]='$id' AND StoragePath IS NULL; IF @@ROWCOUNT<>1 THROW 51000,'No se actualizo exactamente un registro',1;"
            & sqlcmd -S $ServerInstance -d $Database -E -C -b -Q $update
            if ($LASTEXITCODE -ne 0) { throw "No se pudo registrar $relative" }
        }
    }
}
Export-LegacyDocument 'OrderInvoices' 'Id' 'PdfData' 'FileName' 'invoices' '.pdf'
Export-LegacyDocument 'OrderDeliveryEvidence' 'Id' 'ImageData' 'FileName' 'evidence' '.bin'

if ($ReleaseDatabaseBlobs) {
    $sql="UPDATE dbo.OrderInvoices SET PdfData=NULL WHERE StoragePath IS NOT NULL AND PdfData IS NOT NULL; UPDATE dbo.OrderDeliveryEvidence SET ImageData=NULL WHERE StoragePath IS NOT NULL AND ImageData IS NOT NULL;"
    if ($PSCmdlet.ShouldProcess($Database,'Remove migrated blobs after a verified backup and rollback window')) { & sqlcmd -S $ServerInstance -d $Database -E -C -b -Q $sql }
} else { Write-Host 'Los blobs se conservaron para rollback. Use -ReleaseDatabaseBlobs solo despues de verificar respaldos y archivos.' }
