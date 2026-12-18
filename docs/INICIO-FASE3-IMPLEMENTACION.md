# Inicio operativo por rol — fase 3

Fecha: 18 de diciembre de 2026. Entorno: desarrollo local.

## Situación anterior

`ReportingDashboard` ocupaba Inicio y cargaba el panel de inteligencia comercial con navegación lateral, periodo, filtros, indicadores, gráficos, rankings y metodología. Seguimiento mensual ya había sido separado en la fase 1, pero Inicio seguía orientado al análisis y no al trabajo diario.

Captura de referencia anterior: `artifacts/navegacion-2026-12-17/admin-claro.png`.

## Organización implementada

- **Inicio:** nuevo `HomeDashboard`, limitado a resumen operativo, cinco pedidos recientes, pendientes de atención y, para Administrador/Vendedor, resumen oficial de Seguimiento mensual.
- **Comercial > Análisis comercial:** mismo `ReportingDashboard`, con sus filtros, pestañas, gráficos, rankings, demanda, aprobaciones y explicaciones. No se creó un segundo panel.
- **Comercial > Seguimiento mensual:** permanece independiente y utiliza el mismo componente y endpoint existentes.
- Los enlaces de pedido abren el detalle existente. “Nueva orden” abre el editor existente. Los indicadores reutilizan el listado y sus filtros de estado existentes.

## Composición por rol

| Perfil | Acción principal | Resumen y pendientes |
|---|---|---|
| Administrador | Nueva orden | Pedidos del día, aprobación, facturación, preparación/despacho, recientes y pendientes generales |
| Vendedor | Nueva orden | Sus pedidos, pendientes, observados/anulados, avance comercial oficial |
| Aprobación comercial | Bandeja mediante pedidos | Pendientes de su decisión y revisados recientes |
| Créditos | Bandeja mediante pedidos | Pendientes de evaluación según la identidad y decisiones autorizadas |
| Facturación | Pedidos | Listos para facturar y facturados recientes |
| Almacén | Pedidos | Preparación/despacho y pedidos en reparto |

El frontend no amplía permisos: `/api/reports/orders` mantiene el filtrado del backend y cada acción abre los flujos existentes.

## Rendimiento y carga

Inicio ya no monta gráficos, rankings, filtros ni explicaciones del panel analítico. Consulta pedidos operativos y, solo para Administrador/Vendedor, el resumen oficial de Seguimiento mensual. La consulta analítica detallada se ejecuta al entrar a **Análisis comercial**. Las cargas de pedidos y seguimiento son independientes, por lo que un resumen comercial lento no bloquea la información operativa.

Medición automatizada a 1440×900: Inicio 369 nodos; Análisis comercial 239 nodos en su vista inicial. La cantidad de recursos acumulados fue 127 antes de abrir análisis y 128 después; el bundle continúa siendo único, por lo que esta fase optimiza trabajo/renderizado y solicitudes de datos, no división de código.

## Validación

- Build TypeScript/Vite satisfactorio.
- Chrome al 100 %: 1920×1080, 1600×900, 1440×900, 1366×768, 1280×720 y 390×844, claro y oscuro.
- Perfiles reales: Administrador, Vendedor y Aprobación comercial.
- Identidades temporales no persistentes: Créditos, Facturación y Almacén; no se modificaron credenciales ni permisos.
- Sin desbordamiento horizontal global en las 12 combinaciones de resolución/tema.
- Las cinco vistas analíticas originales permanecen accesibles desde Comercial.
- Noviembre de 2026: 2,985 movimientos y S/ 2,459,697.42.
- Consolidación de 471 clientes validada mediante el postcheck transaccional existente.

Prueba reproducible: `tests/home-phase3-ui.mjs`.

## Evidencias

Directorio: `artifacts/inicio-fase3-2026-12-18/`.

- `administrador-claro-1440x900.png`
- `vendedor-claro-1440x900.png`
- `comercial-claro-1440x900.png`
- `creditos-claro-1440x900.png`
- `facturacion-claro-1440x900.png`
- `almacen-claro-1440x900.png`
- `admin-light-1920x1080.png`, `admin-dark-1920x1080.png`
- `admin-light-390x844.png`, `admin-dark-390x844.png`
- `analisis-comercial.png`

## Limitaciones

- Las cuentas persistidas de Créditos, Facturación y Almacén continúan sin credenciales demo utilizables; se comprobaron con identidad temporal autorizada y datos reales servidos por la API de la sesión local.
- El endpoint operativo disponible no expone condición de pago ni observaciones en el resumen. Esos datos continúan en el detalle del pedido; no se duplicó ni amplió el contrato de API.
- Correcciones/refacturaciones no tienen un contador independiente en `/api/reports/orders`; Facturación conserva su acceso desde el listado existente sin inventar una métrica.
