# Seguimiento comercial y cartera

## Desarrollo local

Aplicar `database/commercial-portfolio.sql` únicamente en la base de Airy. La migración requiere el catálogo de clientes, vendedores y códigos, el histórico existente, las tablas de seguimiento y la migración de condición de venta. También se incluyó al final del inicializador de la base local. No rellena ni modifica las asignaciones reales y es idempotente.

### Atribución y cierres

- Los movimientos conservan su vendedor original y sus importes netos. La vista de cartera cruza el código interno del cliente con la asignación efectiva en la fecha elegida. Como punto de partida, se reutiliza una coincidencia inequívoca por código en las asignaciones históricas que Airy ya tenía. Consultar una fecha anterior a ese registro no reconstruye una asignación que nunca se guardó.
- Una excepción de categoría y código prevalece sobre una regla general de categoría. En su ausencia, Menaje se suma a Alimentos y Art. Limpieza a Limpieza. Las categorías fijas tienen prioridad sobre el canal. Autoservicios incluye los códigos agrupados en Retail. Oficina y Otros requieren categoría o grupo identificable. Solo Licores sin canal especial utiliza la cartera. Los movimientos sin clasificación o vínculo se mantienen en el total.
- La redistribución compara la asignación esperada con la efectiva, registra cambios en una única transacción y rechaza una fecha que sobreescribiría una operación futura. La reversión agrega una operación y se rechaza si alguno de sus clientes ya fue modificado por una operación posterior.
- El cierre congela el resultado íntegro, la fecha y el año de comparación, las asignaciones usadas, la revisión de reglas y el usuario. Reabrir el periodo permite generar otra versión. La consulta histórica lee la versión guardada. El detalle de movimientos de la conciliación corresponde a los modos dinámicos.

### Próxima carga de ventas

1. En **Configuración → Histórico de ventas**, descargar la plantilla. Obtener un identificador estable y único por línea de origen, incluso para las líneas de un mismo documento. Mantener como texto los códigos con ceros iniciales. Completar `VN` y `SOLES` por separado y mantener los signos de devoluciones y notas de crédito. VN alimenta el cálculo. SOLES y el contenido original se conservan en el detalle de auditoría.
2. Validar antes de confirmar. El mismo identificador y contenido se marca como duplicado. El mismo identificador con cambios requiere autorización explícita y motivo. La versión anterior se conserva y solo la versión vigente se usa en el cálculo. Para corregir una línea anterior sin identificador compatible, completar `ORIGEN_HISTORICO` y `FILA_HISTORICA` con la referencia obtenida al exportar el detalle. Se exige coincidencia por fecha, documento, cliente, producto y vendedor original. Las líneas del mes sin enlace quedan observadas para revisión. La confirmación enlaza las versiones y conserva la fila original.
3. En **Configuración → Distribución de clientes**, descargar la plantilla que cruza el código interno del cliente con el código comercial de destino. Cargar el archivo y revisar los códigos desconocidos o ambiguos. Indicar fecha, motivo y corte, y comprobar los importes e igualdad del total antes de confirmar.
4. Revisar reglas y agrupaciones. Revisar las columnas pendientes en **Seguimiento mensual**. Seleccionar un importe para consultar y exportar los movimientos que lo componen.
5. Ejecutar `tests/commercial-november-acceptance.sql` al completar la carga y distribución definitivas. Revisar cualquier diferencia antes de cerrar. El script solo consulta y contiene las referencias de aceptación proporcionadas.

### Validación

- `tests/commercial-portfolio-synthetic.sql` ejecuta casos en una transacción y revierte las filas sintéticas. Usarlo solo en desarrollo.
- `tests/commercial-portal-smoke.mjs` valida API, Chrome y permisos contra Airy local. Recibe `AIRY_TEST_ADMIN` y `AIRY_TEST_ADMIN_PASSWORD`. Las credenciales opcionales `AIRY_TEST_SELLER` y `AIRY_TEST_SELLER_PASSWORD` habilitan la prueba de acceso restringido.
- `tests/commercial-import-synthetic.mjs` comprueba la confirmación real, un duplicado y una corrección autorizada en noviembre de 2098. Ejecutarlo solo en una base local de pruebas con un prefijo único `AIRY_IMPORT_FIXTURE`. Crea lotes ficticios y devuelve sus GUID para identificar sus filas.
