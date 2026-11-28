# Preparación futura para SaaS (no activada)

La versión preparada sigue siendo de una sola empresa. No se debe aceptar una segunda empresa hasta completar y probar todo este plan.

## Modelo de aislamiento

1. Crear `Tenants` con identificador inmutable y estado, y `TenantUsers` para la relación usuario/empresa.
2. Añadir `TenantId NOT NULL` a cada tabla de negocio: usuarios, pedidos, clientes, vendedores, stock, aprobaciones, notificaciones, dispositivos, facturas, evidencias, configuración y auditoría.
3. Sustituir claves e índices globales por claves compuestas que incluyan `TenantId`. Toda clave foránea entre datos empresariales debe incluirlo para impedir referencias cruzadas incluso ante un error del código.
4. Resolver el tenant en autenticación mediante una membresía validada en servidor. Nunca aceptar `TenantId` enviado por el navegador como autoridad.
5. Aplicar filtros obligatorios en repositorios/servicios y, como segunda barrera, Row-Level Security de SQL Server con `SESSION_CONTEXT('TenantId')`.
6. Guardar documentos bajo `tenants/{TenantId}/...`; validar la ruta y autorización antes de cada lectura. Preparar cifrado y claves por empresa.
7. Separar configuraciones, secuencias, cuotas, trabajos en segundo plano, SSE, Web Push, caché y auditoría por tenant.

## Puerta de activación

- Migración ensayada sobre una copia anonimizada y con reconciliación de conteos.
- Pruebas automáticas negativas que intenten leer, modificar, descargar y recibir eventos de otra empresa.
- Pruebas de claves foráneas y Row-Level Security.
- Restauración completa y restauración selectiva por empresa documentadas.
- Revisión de seguridad independiente y monitoreo de accesos cruzados.

Hasta superar esa puerta, no mostrar selector de empresa, no crear usuarios externos y no comercializar el sistema como multiempresa.
