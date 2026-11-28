# Instalación de LC Group en un servidor Windows

Esta guía prepara, pero no ejecuta, la instalación en Windows Server 2022:

- IIS público: React en `C:\LCGroup\Web`.
- API .NET 10: `C:\LCGroup\API`, enlazada únicamente a `127.0.0.1:5100`.
- SQL Server 2025 Express: `SERVIDOR-SQL\SQLEXPRESS`, base existente `LCGroup`.
- Documentos privados: `C:\LCGroup\Data\Documents`.
- Backups: `C:\LCGroup\Backups`; herramientas: `C:\LCGroup\Tools`.

No se usa Vercel, MonsterASP.NET, cPanel ni SQL Server Agent. IIS publica `/api` mediante URL Rewrite y ARR, conservando cookies, SSE y Web Push bajo el mismo origen HTTPS.

## 0. Requisitos

Ejecute PowerShell como Administrador. Instale IIS, URL Rewrite 2.1, ARR 3.0, ASP.NET Core Hosting Bundle .NET 10 y `sqlcmd`. Configure un certificado TLS para el sitio y otro certificado confiable en SQL Server; la conexión del API usa `Encrypt=True;TrustServerCertificate=False`.

No exponga TCP 1433 ni 5100. Publique 443 y, si se necesita para redirección o renovación, 80. SQL Browser puede permanecer deshabilitado porque el API usa la instancia local nombrada.

Verificación inicial, sin modificar el servidor:

```powershell
cd C:\Paquetes\LCGroup-Gestion-Pedidos
.\production\scripts\Test-ProductionPrerequisites.ps1
sqlcmd -S 'SERVIDOR-SQL\SQLEXPRESS' -d master -E -C -b -Q "SELECT @@SERVERNAME,SERVERPROPERTY('Edition'),SERVERPROPERTY('ProductVersion'),DB_ID(N'LCGroup');"
```

Deténgase si no aparece la edición Express, la versión esperada o el identificador de `LCGroup`.

## 1. Compilar la versión Release

En una máquina con .NET SDK 10 y Node.js 22 LTS:

```powershell
cd C:\Codigo\LCGroup-Gestion-Pedidos
.\production\scripts\Build-Release.ps1
```

El resultado queda en `production\artifacts\release\API` y `Web`. Copie ese directorio al servidor por un canal administrativo. No copie archivos `.env` con secretos.

## 2. Preparar IIS, directorios y permisos

```powershell
cd C:\Paquetes\LCGroup-Gestion-Pedidos
.\production\scripts\Install-IIS.ps1 `
  -HostName 'pedidos.sudominio.com' `
  -CertificateThumbprint 'HUELLA_TLS_SIN_ESPACIOS' `
  -SqlServiceIdentity 'NT SERVICE\MSSQL$SQLEXPRESS'
```

El script crea los App Pools `LCGroup-Web` y `LCGroup-API`, los directorios definitivos, el proxy `/api`, la escucha interna 5100 y ACL para:

- `IIS APPPOOL\LCGroup-Web`: lectura de `C:\LCGroup\Web`.
- `IIS APPPOOL\LCGroup-API`: lectura de `API` y modificación de documentos/logs.
- `NT SERVICE\MSSQL$SQLEXPRESS`: modificación de `Backups\Database` y `Backups\TransactionLogs`.

Compruebe:

```powershell
Get-Website LCGroup-Web,LCGroup-API
Get-WebBinding -Name LCGroup-Web
Get-Acl C:\LCGroup\Data\Documents | Format-List
Get-Acl C:\LCGroup\Backups\Database | Format-List
```

## 3. Preparar la base vacía LCGroup

`Install-Database.sql` exige que `LCGroup` ya exista, configura recuperación FULL y no crea ni elimina datos. El instalador usa una lista canónica de migraciones: excluye `demo-seed.sql`, `monsterasp-seed-demo.sql`, `local-vendedores-prueba.sql`, `2026-11-24-monsterasp-update.sql` y cualquier script de proveedor anterior.

```powershell
sqlcmd -S 'SERVIDOR-SQL\SQLEXPRESS' -d master -E -C -b `
  -i .\production\sql\Install-Database.sql -v DatabaseName="LCGroup"

sqlcmd -S 'SERVIDOR-SQL\SQLEXPRESS' -d master -E -C -b -Q "BACKUP DATABASE [LCGroup] TO DISK=N'C:\LCGroup\Backups\Database\LCGroup-before-schema.bak' WITH INIT,CHECKSUM; RESTORE VERIFYONLY FROM DISK=N'C:\LCGroup\Backups\Database\LCGroup-before-schema.bak' WITH CHECKSUM;"

.\production\scripts\Invoke-DatabaseMigrations.ps1 `
  -ServerInstance 'SERVIDOR-SQL\SQLEXPRESS' `
  -Database 'LCGroup' `
  -RequireEmptyDatabase `
  -WhatIf

.\production\scripts\Invoke-DatabaseMigrations.ps1 `
  -ServerInstance 'SERVIDOR-SQL\SQLEXPRESS' `
  -Database 'LCGroup' `
  -RequireEmptyDatabase

sqlcmd -S 'SERVIDOR-SQL\SQLEXPRESS' -d LCGroup -E -C -b `
  -i .\production\sql\Verify-ProductionSchema.sql
```

Con `-RequireEmptyDatabase`, el proceso se detiene si ya existen tablas y verifica al final que `Users`, `Orders`, `Products`, `Clients` y `Sellers` continúen sin filas. Para futuras actualizaciones controladas, omita ese parámetro.

Si una migración inicial falla, no ejecute seeds ni borre tablas individualmente. Guarde el error, corrija la causa y vuelva a ejecutar el mismo listado sin `-RequireEmptyDatabase`; las migraciones son expansivas e idempotentes. Si el esquema quedó inconsistente y todavía no hay datos reales, restaure conscientemente `LCGroup-before-schema.bak` antes de repetir. No use `WITH REPLACE` sin confirmar que la base continúa vacía.

Otorgue acceso al App Pool después de crear el esquema:

```powershell
sqlcmd -S 'SERVIDOR-SQL\SQLEXPRESS' -d master -E -C -b `
  -i .\production\sql\Grant-IisDatabaseAccess.sql `
  -v DatabaseName="LCGroup" AppPoolIdentity="IIS APPPOOL\LCGroup-API"
```

## 4. Crear el administrador real

No se instala ningún usuario ficticio. Cree una sola cuenta administrativa real, eligiendo usted el nombre y contraseña:

```powershell
$adminPassword=Read-Host 'Contraseña del administrador real' -AsSecureString
.\production\scripts\New-InitialAdmin.ps1 `
  -UserName 'NOMBRE_ADMIN_REAL' `
  -Password $adminPassword `
  -WhatIf
.\production\scripts\New-InitialAdmin.ps1 `
  -UserName 'NOMBRE_ADMIN_REAL' `
  -Password $adminPassword
```

El script solo funciona cuando `Users` está vacía. Las demás cuentas se crean posteriormente desde el módulo de usuarios.

## 5. Configurar secretos

```powershell
$vapid=Read-Host 'Clave privada VAPID' -AsSecureString
.\production\scripts\Set-ProductionSecrets.ps1 `
  -PublicOrigin 'https://pedidos.sudominio.com' `
  -SqlConnection 'Server=SERVIDOR-SQL\SQLEXPRESS;Database=LCGroup;Integrated Security=True;Encrypt=True;TrustServerCertificate=False;MultipleActiveResultSets=True' `
  -VapidSubject 'mailto:soporte@sudominio.com' `
  -VapidPublicKey 'CLAVE_PUBLICA_REAL' `
  -VapidPrivateKey $vapid
Restart-Service WAS -Force
```

## 6. Desplegar y verificar

```powershell
.\production\scripts\Deploy-Release.ps1 -PackageRoot 'D:\Paquetes\LCGroup\release' -WhatIf
.\production\scripts\Deploy-Release.ps1 -PackageRoot 'D:\Paquetes\LCGroup\release'
Invoke-WebRequest 'https://pedidos.sudominio.com/api/health/live' -UseBasicParsing
Invoke-WebRequest 'https://pedidos.sudominio.com/api/health/ready' -UseBasicParsing
```

Pruebe login, roles, pedidos, stock, aprobaciones, correcciones, facturas, evidencias, reportes, SSE y Web Push. Si la comprobación falla, no continúe: revise Windows Event Log, IIS logs y permisos. Para volver a la aplicación anterior:

```powershell
.\production\scripts\Rollback-Release.ps1 -ReleaseId AAAAMMDD-HHMMSS -WhatIf
.\production\scripts\Rollback-Release.ps1 -ReleaseId AAAAMMDD-HHMMSS
```

## 7. Backups en SQL Server Express

SQL Express no tiene SQL Server Agent. Se usa exclusivamente el Programador de tareas con una cuenta local dedicada.

```powershell
$backupPassword=Read-Host 'Contraseña de SERVIDOR-LCGROUP\LCGroupBackup' -AsSecureString
New-LocalUser -Name 'LCGroupBackup' -Password $backupPassword -PasswordNeverExpires

sqlcmd -S 'SERVIDOR-SQL\SQLEXPRESS' -d master -E -C -b `
  -i .\production\sql\Grant-BackupAccess.sql `
  -v DatabaseName="LCGroup" BackupIdentity="SERVIDOR-LCGROUP\LCGroupBackup"

icacls C:\LCGroup\Backups /grant 'SERVIDOR-LCGROUP\LCGroupBackup:(OI)(CI)M' /T
icacls C:\LCGroup\Data\Documents /grant 'SERVIDOR-LCGROUP\LCGroupBackup:(OI)(CI)RX' /T
Copy-Item .\production\scripts\Backup-LCGroup.ps1 C:\LCGroup\Tools\ -Force
```

Primero valide FULL y cree el respaldo completo que inicia la cadena de logs:

```powershell
sqlcmd -S 'SERVIDOR-SQL\SQLEXPRESS' -d master -E -C -b -Q "IF DATABASEPROPERTYEX(N'LCGroup',N'Recovery')<>N'FULL' THROW 51060,'LCGroup no está en FULL',1;"
C:\LCGroup\Tools\Backup-LCGroup.ps1 -Mode Full
sqlcmd -S 'SERVIDOR-SQL\SQLEXPRESS' -d master -E -C -b -Q "SELECT TOP(1) database_name,type,backup_start_date,backup_finish_date FROM msdb.dbo.backupset WHERE database_name=N'LCGroup' AND type='D' ORDER BY backup_finish_date DESC;"
```

Solo si el respaldo completo y `RESTORE VERIFYONLY` finalizaron correctamente, registre las tareas:

```powershell
.\production\scripts\Register-BackupTask.ps1 `
  -TaskUser 'SERVIDOR-LCGROUP\LCGroupBackup' `
  -ServerInstance 'SERVIDOR-SQL\SQLEXPRESS' `
  -Database 'LCGroup' `
  -At '02:00'
Get-ScheduledTask 'LCGroup-Daily-Backup','LCGroup-TransactionLog-Backup'
```

Se crea un backup completo y documental diario, y un backup del log cada 15 minutos. Copie backups cifrados fuera del servidor y supervise `C:\LCGroup\Backups\Logs\backup.log` y el historial del Programador de tareas.

## 8. Recuperación ensayada

Nunca pruebe restauraciones sobre producción. En una instancia de prueba:

```powershell
.\production\scripts\Restore-LCGroup.ps1 `
  -DatabaseBackup 'D:\Restauracion\LCGroup-20261126-020000.bak' `
  -TransactionLogBackups @(
    'D:\Restauracion\LCGroup-20261126-021500.trn',
    'D:\Restauracion\LCGroup-20261126-023000.trn'
  ) `
  -DocumentsSnapshot 'D:\Restauracion\Documents' `
  -ServerInstance 'SERVIDOR-AISLADO\SQLEXPRESS' `
  -Database 'LCGroup' `
  -WhatIf
```

Quite `-WhatIf` solamente en la instancia aislada. Después ejecute `Verify-ProductionSchema.sql`, compare conteos y hashes documentales, y pruebe la aplicación. Una restauración de producción requiere ventana aprobada, backup previo y confirmación explícita del script.

## Actualizaciones posteriores

1. Backup completo verificado.
2. Compilar un release nuevo.
3. Ejecutar migraciones expansivas sin `-RequireEmptyDatabase`.
4. Desplegar con `Deploy-Release.ps1`.
5. Verificar salud y funciones.
6. Si falla el código, usar `Rollback-Release.ps1`; si falla una migración, restaurar en una instancia aislada antes de decidir la recuperación de producción.
