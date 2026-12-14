# Referencias de órdenes históricas

La migración `database/historical-order-references.sql` asigna referencias de consulta a los movimientos efectivos de 2025 y 2026. La identidad documental usa el año y los códigos normalizados de cliente y comprobante. Cada fila de origen queda vinculada por `SourceDataset` y `SourceRow`. Los comprobantes de devolución, anulación, crédito y débito conservan sus importes y se identifican como ajustes.

La serie usa el código original de vendedor y el mes y año de la primera fecha de venta registrada. El desempate usa cliente y comprobante. Para `CFN01002062` se usa el 4 de noviembre de 2025 como fecha de referencia. Sus líneas de noviembre y diciembre conservan sus fechas y aparecen bajo el mismo correlativo en ambos periodos del seguimiento. Su importe conjunto es **−S/ 4,167.60**.

El asignador de órdenes operativas y la migración toman el mismo bloqueo transaccional y consultan las secuencias registradas en ambas tablas. Una nueva ejecución conserva las referencias y añade solo documentos o enlaces faltantes. La referencia reconstruida se identifica como tal en el detalle de solo lectura. Solo un comprobante activo, inequívoco y del mismo cliente puede abrir una orden operativa existente.

En desarrollo local, verificar un respaldo antes de aplicar la migración y ejecutar `tests/historical-order-references.sql` después de aplicarla.
