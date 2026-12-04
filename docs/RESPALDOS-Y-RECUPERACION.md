# Respaldo y recuperación de Airy

## Estado de la implementación

El módulo separa tres responsabilidades:

1. React muestra estado e historial reales y crea solicitudes autenticadas.
2. ASP.NET Core restringe `/api/backups` al rol `Admin`, valida la base autorizada, bloquea Development y escribe solicitudes sin aceptar rutas del navegador.
3. Las tareas de Windows ejecutan los respaldos aunque IIS o los navegadores estén detenidos. Los manifiestos y el bloqueo de mantenimiento viven fuera de la base restaurable.

La configuración predeterminada está desactivada. Ningún script de producción se ejecuta durante compilación, despliegue ni inicio de Airy.

## Límites de seguridad

- `AllowedDatabase` debe coincidir con el catálogo de la conexión de Airy.
- `MGSA` y `LCGROUP` se rechazan explícitamente.
- No se reciben rutas de archivos desde la interfaz.
- Las descargas requieren sesión de administrador y solo resuelven archivos registrados bajo `StoragePath`.
- Las operaciones se serializan con el mutex global `AiryBackupOperation`.
- Los secretos, la cadena SQL, la cuenta de tareas y el archivo real de configuración no se guardan en Git.
- La cuenta habitual de la API no debe ser `sa`. La cuenta dedicada de las tareas necesita solo conexión, `db_backupoperator` sobre Airy y escritura en las carpetas de respaldo. Para restaurar se utilizará otra identidad administrativa controlada.

## Activación en Windows Server

1. Copiar `Tools\Backup\BackupSettings.example.json` a una ruta protegida fuera de IIS, renombrarlo a `BackupSettings.json` y completar servidor, base y almacenamiento.
2. Configurar la sección `Backup` de ASP.NET Core mediante variables de entorno (`Backup__Enabled`, `Backup__AllowedDatabase`, `Backup__StoragePath`, etc.).
3. Ejecutar como administrador:

```powershell
.\Test-BackupPrerequisites.ps1 -ConfigurationPath C:\Airy\Configuracion\BackupSettings.json
.\Install-BackupService.ps1 -ConfigurationPath C:\Airy\Configuracion\BackupSettings.json -TaskUser DOMINIO\AiryBackup
```

4. Con una ventana de mantenimiento aprobada, establecer `Enabled=true`, ejecutar `Enable-BackupService.ps1` y comprobar el respaldo completo inicial. Este es el único script que cambia Airy a recuperación `FULL`.
5. No habilitar `AllowRestore` hasta completar el ensayo de restauración descrito abajo.

## Cadena y conservación

El ejecutor usa `BACKUP DATABASE`, `DIFFERENTIAL` y `BACKUP LOG` con `CHECKSUM`; luego ejecuta `RESTORE VERIFYONLY` y `RESTORE HEADERONLY`. Los respaldos completos manuales y preventivos usan `COPY_ONLY`. El FULL de activación no usa `COPY_ONLY`, porque establece la base diferencial inicial.

Cada manifiesto contiene SHA-256, `database_backup_lsn`, `checkpoint_lsn`, `first_lsn`, `last_lsn`, recovery fork, fechas SQL e indicador `COPY_ONLY`. `RecoveryPlanner.psm1` selecciona el FULL normal más reciente, el diferencial cuyo `database_backup_lsn` corresponde al `checkpoint_lsn` del FULL y los logs continuos que cubren el `STOPAT`. Una discontinuidad cancela la operación.

`Invoke-BackupRetention.ps1` conserva el último FULL normal anterior al límite como ancla y todos los diferenciales/logs posteriores. Si no existe un ancla válida no elimina nada. Los manifiestos retirados se mueven al registro de auditoría. La tarea se instala a las 03:30, pero solo opera cuando el módulo está habilitado.

## Restauración y pérdida total

`Restore-Backup.ps1` está implementado, pero permanece bloqueado mediante `Enabled=false`, `AllowRestore=false`, confirmación explícita y reautenticación web. Su secuencia es:

1. construir y validar la cadena LSN;
2. verificar todos los archivos;
3. adquirir el mutex exclusivo y persistir `maintenance.lock`;
4. crear un FULL preventivo `COPY_ONLY`;
5. obtener archivos lógicos con `RESTORE FILELISTONLY`;
6. restaurar FULL, diferencial y logs en una base temporal con rutas `MOVE` independientes y `STOPAT`;
7. ejecutar `DBCC CHECKDB` sobre la temporal;
8. detener los App Pools;
9. renombrar la base vigente como base de seguridad y conmutar la temporal como Airy;
10. comprobar nuevamente la integridad y reiniciar IIS;
11. conservar auditoría externa y la base anterior para recuperación controlada.

Si falla después de la conmutación, intenta devolver los nombres originales. Si también falla la reversión, conserva el modo mantenimiento y registra ambas fallas; no vuelve a habilitar Airy automáticamente.

Antes de habilitarlo en producción deben validarse:

- versión/edición de SQL Server y rutas obtenidas con `RESTORE FILELISTONLY`;
- restauración de la cadena en una base temporal mediante `MOVE`, sin `WITH REPLACE`;
- `DBCC CHECKDB` sobre la base temporal;
- respaldo preventivo y tail-log cuando proceda;
- App Pools reales y modo mantenimiento persistente;
- conmutación controlada, invalidación de sesiones y retorno seguro al estado previo;
- comportamiento real de `RESTORE FILELISTONLY` con la edición instalada y todos los tipos de archivos SQL utilizados.

Para pérdida completa: reinstalar la misma versión o una superior de SQL Server, restaurar el último FULL, el diferencial compatible y los logs en orden; recuperar Documentos, configuración protegida, certificados y claves de Data Protection; restablecer ACL; instalar IIS y las tareas; ejecutar las verificaciones; y solo después habilitar los App Pools. Un backup de SQL Server no se puede restaurar en una versión anterior del motor.

## Validaciones pendientes en servidor

- permisos de la cuenta del servicio SQL Server sobre ambos destinos;
- disponibilidad de compresión/cifrado según edición;
- `sqlcmd`, PowerShell y Task Scheduler en Windows Server 2012 R2;
- zona horaria efectiva de Windows para Lima;
- prueba de desconexión, reinicio, falta de espacio, archivo corrupto y cadena incompleta;
- ensayo de restauración aislada y recuperación del estado anterior;
- integración de alertas fallidas con las notificaciones operativas.

No debe presentarse la restauración como operativa hasta superar esas pruebas en el servidor físico.

## Conservación durante actualizaciones

El paquete coloca herramientas en `Tools\Backup`, pero `StoragePath`, `RestoreStagingPath`, configuración, manifiestos, auditoría y respaldos viven fuera de los directorios `Web` y `API`. `Build-Release.ps1` no copia ni elimina el repositorio de respaldos. Los scripts de instalación usan `New-Item -Force` y registro idempotente de tareas; no borran respaldos existentes.

## Pruebas aisladas

```powershell
.\tests\backup\RecoveryPlanner.Tests.ps1
.\tests\backup\DevelopmentGuard.Tests.ps1
```

Estas pruebas usan objetos LSN ficticios y una carpeta temporal eliminada al finalizar. Cubren FULL/diferencial/log, `COPY_ONLY`, cadena incompleta, retención segura y rechazo de Development. No conectan con SQL Server.

## Clasificación final

### Implementada y comprobada

- bloqueo de Development sin creación de carpetas;
- rechazo explícito de MGSA/LCGROUP;
- autorización administrativa y reautenticación para solicitar restauración;
- planificación FULL + diferencial + logs y detección de huecos LSN mediante simulaciones;
- política conservadora de retención mediante simulaciones;
- exclusión de FULL `COPY_ONLY` como base diferencial;
- serialización por mutex, rutas canónicas y empaquetado de herramientas;
- compilación del frontend y backend y análisis sintáctico de PowerShell.

### Implementada, pendiente de validación en producción

- BACKUP FULL, diferencial y log;
- captura de metadatos LSN desde `msdb`;
- verificación SQL y SHA-256;
- restauración `STOPAT` en base temporal;
- respaldo preventivo;
- `DBCC CHECKDB`, conmutación, reversión y modo mantenimiento;
- limpieza física de cadenas vencidas;
- tareas programadas, permisos, destinos secundarios y descargas;
- recuperación independiente mediante PowerShell.

### Pendiente de desarrollo

- backup tail-log previo a restauración cuando la base aún sea accesible;
- copia coordinada y restauración de archivos persistentes distintos de SQL;
- invalidación explícita de todas las sesiones después de restaurar;
- alertas del ejecutor independiente hacia notificaciones cuando la API no esté disponible;
- eliminación aprobada de la base de seguridad después del periodo de observación.

## Checklist de activación física

- [ ] Confirmar Windows Server, PowerShell, IIS, Hosting Bundle, `sqlcmd` y versión/edición de SQL Server.
- [ ] Crear cuentas separadas para API, SQL Server y tareas; no usar `sa`.
- [ ] Copiar y proteger `BackupSettings.json` fuera de IIS/Git.
- [ ] Configurar `ServerInstance`, `AllowedDatabase=Airy`, `StoragePath`, `RestoreStagingPath`, destino secundario y App Pools.
- [ ] Configurar variables `Backup__*` de ASP.NET Core y mantener `Enabled=false`, `AllowRestore=false`.
- [ ] Conceder ACL a las cuentas del servicio SQL y de tareas.
- [ ] Ejecutar `Test-BackupPrerequisites.ps1`.
- [ ] Ejecutar `Install-BackupService.ps1` y revisar las cinco tareas instaladas.
- [ ] Activar `Enabled=true` y ejecutar `Enable-BackupService.ps1` en ventana aprobada.
- [ ] Verificar el FULL inicial, sus LSN, SHA-256 y `RESTORE VERIFYONLY`.
- [ ] Comprobar diferenciales y logs durante al menos un ciclo completo.
- [ ] Simular poco espacio, archivo corrupto, hueco LSN, reinicio e intento concurrente.
- [ ] Ensayar restauración en servidor aislado y validar aplicación, documentos y permisos.
- [ ] Ensayar fallo después de conmutación y confirmar reversión/mantenimiento.
- [ ] Validar retención primero sin `-Apply` y revisar el FULL ancla.
- [ ] Habilitar `AllowRestore=true` únicamente después de aprobar el ensayo.
- [ ] Documentar responsables, RPO/RTO, ruta secundaria y procedimiento de emergencia.
