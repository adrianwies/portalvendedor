[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$ServerInstance,
    [string]$Database='LCGroup',
    [string]$DatabaseScripts=(Resolve-Path (Join-Path $PSScriptRoot '..\..\database')).Path,
    [string]$ProductionSql=(Resolve-Path (Join-Path $PSScriptRoot '..\sql')).Path,
    [switch]$RequireEmptyDatabase
)
$ErrorActionPreference='Stop'
if (-not (Get-Command sqlcmd -ErrorAction SilentlyContinue)) { throw 'Instale Microsoft SQL Server Command Line Utilities (sqlcmd).' }
$ordered=@(
  'demo-schema.sql',
  '2026-11-18-notifications.sql','2026-11-19-order-units.sql','2026-11-20-stock-perseo-total.sql',
  '2026-11-21-stock-current-catalog.sql','2026-11-22-fulfillment.sql','2026-11-23-fulfillment-notifications.sql',
  '2026-11-25-invoices-rejections.sql','2026-11-26-approval-workflow.sql','2026-11-27-order-corrections.sql',
  '2026-11-28-delivery-corrections.sql','2026-11-29-mixed-order-quantities.sql','2026-11-30-seller-correction-flow.sql',
  '2026-12-01-delivery-evidence.sql','2026-12-02-user-profile.sql','2026-12-03-notification-settings.sql',
  '2026-12-04-private-document-storage.sql','2026-12-05-unmet-demand.sql','2026-12-06-correction-demand.sql','2026-12-07-monthly-sales-tracking.sql','2026-12-08-sales-tracking-groups.sql','2026-12-09-repair-sales-tracking-groups.sql'
)
if($ordered -contains 'demo-seed.sql' -or $ordered -contains 'monsterasp-seed-demo.sql'){throw 'La lista de producción contiene un seed prohibido.'}
if($RequireEmptyDatabase){
  & sqlcmd -S $ServerInstance -d $Database -E -C -b -Q "IF EXISTS(SELECT 1 FROM sys.tables WHERE is_ms_shipped=0) THROW 51010,'La base no esta vacia; quite -RequireEmptyDatabase para una actualizacion controlada.',1;"
  if($LASTEXITCODE -ne 0){throw 'La verificacion de base vacia fallo.'}
}
foreach ($name in $ordered | Select-Object -Unique) {
    $path=Join-Path $DatabaseScripts $name
    if (-not (Test-Path $path)) { $path=Join-Path $ProductionSql $name }
    if (-not (Test-Path $path)) { throw "No se encontro $name" }
    if ($PSCmdlet.ShouldProcess("$Database/$name", 'Apply idempotent SQL migration')) {
        & sqlcmd -S $ServerInstance -d $Database -E -C -b -I -i $path
        if ($LASTEXITCODE -ne 0) { throw "Fallo la migracion $name" }
    }
}
if($WhatIfPreference){Write-Host 'Simulación terminada; no se verificó el esquema porque no se aplicaron cambios.';return}
& sqlcmd -S $ServerInstance -d $Database -E -C -b -i (Join-Path $ProductionSql 'Verify-ProductionSchema.sql')
if($LASTEXITCODE -ne 0){throw 'La verificacion final del esquema fallo.'}
if($RequireEmptyDatabase){
  & sqlcmd -S $ServerInstance -d $Database -E -C -b -Q "IF EXISTS(SELECT 1 FROM dbo.Users) OR EXISTS(SELECT 1 FROM dbo.Orders) OR EXISTS(SELECT 1 FROM dbo.Products) OR EXISTS(SELECT 1 FROM dbo.Clients) OR EXISTS(SELECT 1 FROM dbo.Sellers) THROW 51011,'La instalacion introdujo datos de demostracion.',1;"
  if($LASTEXITCODE -ne 0){throw 'Se detectaron datos que no deben existir en una instalacion vacia.'}
}
Write-Host 'Esquema completo verificado. demo-seed.sql, datos locales y scripts MonsterASP.NET fueron excluidos.'
