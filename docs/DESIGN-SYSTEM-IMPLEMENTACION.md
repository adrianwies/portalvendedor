# Implementación visual centralizada — fase 2

Fecha: 17 de diciembre de 2026. Entorno: desarrollo local.

## Arquitectura implementada

- `web/airy-tokens.css`: tokens tipográficos, corporativos, semánticos, espaciales, dimensionales, capas, movimiento y temas.
- `web/airy-components.css`: encabezados, controles, tarjetas, tablas, diálogos, estados, notificaciones, toasts y responsive compartidos.
- `docs/AIRY-DESIGN-SYSTEM.md`: normas y ejemplos para futuros desarrollos.
- `AGENTS.md`: cumplimiento obligatorio para futuros cambios realizados por Codex.

La nueva capa se carga al final de la cascada. Mantiene los CSS locales como estructura especializada mientras sustituye valores visuales dispersos mediante tokens compatibles. No se creó una identidad paralela.

## Referencia computada de Órdenes de pedido

| Elemento | Valor efectivo consolidado |
|---|---|
| Familia | Inter, system-ui, -apple-system, Segoe UI, sans-serif |
| Título de página | 23 px / 800 / 27.6 px |
| Texto e input | 12 px / 400 / 18 px de texto general |
| Acción primaria | 11 px / 700 / 38 px de alto |
| Encabezado de tabla | 10.5 px / 700 / 40 px de alto |
| Título móvil | 19 px |

Los estilos computados se verifican en Chrome; no se limitaron a comprobar la existencia de variables.

## Identidad y espaciado

Se conservaron el logotipo y los colores LC Group: `#0879b7`, `#123a58` y `#0ba3ce`. Se añadieron únicamente superficies, bordes y estados semánticos compatibles.

El espaciado usa una escala de 4 px. Los márgenes de página son fluidos entre 16 y 32 px. Se normalizaron alturas de controles, radios, sombras, encabezados, separación de tarjetas y cuatro anchos de modal.

## Mejoras por área

- Inicio: superficies, tipografía, tarjetas e indicadores alineados con Pedidos.
- Pedidos: referencia preservada; mejor alineación de página, tarjetas, tabla, filtros y responsive.
- Clientes, Vendedores, Usuarios y Stock: encabezados, buscadores, tablas, controles y diálogos normalizados.
- Seguimiento mensual: consume tokens globales, conservando su matriz especializada.
- Distribución de clientes: superficies y jerarquía armonizadas sin alterar el flujo aprobado.
- Códigos y canales: diálogo amplio y controles coherentes; comportamiento intacto.
- Administración y Mi cuenta: tipografía, superficies, tarjetas, preferencias y dispositivos centralizados.
- Retail, históricos, integraciones y respaldos: heredan tipografía, controles, bordes y márgenes; sus asistentes especializados permanecen intactos.
- Login: conserva identidad y utiliza los tokens globales de tipografía, superficie y foco.
- Temas: claro y oscuro comparten dimensiones y jerarquía; cambia únicamente la semántica cromática.

## Notificaciones

- Panel compacto con jerarquía clara entre título, descripción y fecha.
- Estado no leído mediante fondo sutil y punto, sin saturación cromática.
- Filtros tratados como control segmentado compacto.
- Toasts sobre superficie neutra con icono y borde semántico; no dependen solo del color.
- Campana, contador, acciones contextuales, preferencias, dispositivos, SSE, Web Push y prevención de duplicados no fueron alterados funcionalmente.

## Consolidación y deuda controlada

La auditoría inicial detectó 64 hojas CSS, 532 declaraciones de tamaño, 729 colores hexadecimales y 976 usos de `!important`. La fase establece una fuente única de verdad y compatibilidad con variables históricas. Dos reglas compartidas usan `!important` de forma documentada para neutralizar capas antiguas; deben retirarse cuando `airy-polish.css` y `visual-audit.css` sean migrados completamente.

No se eliminaron masivamente estilos antiguos porque hacerlo sin revisar cada estado interno habría creado riesgo funcional y visual. Las nuevas reglas de `AGENTS.md` impiden aumentar esa deuda.

## Validación

- Build TypeScript/Vite: satisfactorio.
- Chrome al 100 %: 1920×1080, 1600×900, 1440×900, 1366×768, 1280×720 y 390×844.
- Temas claro y oscuro: 12 combinaciones satisfactorias.
- Sin desbordamiento global en las 12 combinaciones.
- Recorrido: Seguimiento mensual, Clientes, Distribución, Vendedores, Códigos, Stock, Usuarios, Retail, históricos, diseño de seguimiento, integraciones, respaldos y Mi cuenta.
- Roles: Administrador, Vendedor y Aprobador reales; Facturación y Almacén con identidad temporal no persistente.
- Regresión de navegación: satisfactoria.
- Noviembre de 2026: **2,985 movimientos y S/ 2,459,697.42**.
- No hubo escritura comercial ni despliegue.

Prueba reproducible: `tests/design-system-visual.mjs`.

## Capturas

- Antes: `artifacts/navegacion-2026-12-17/admin-claro.png`.
- Después de Inicio: `artifacts/design-system-2026-12-17/inicio-despues.png`.
- Pedidos claro: `artifacts/design-system-2026-12-17/pedidos-light-1920x1080.png`.
- Pedidos oscuro móvil: `artifacts/design-system-2026-12-17/pedidos-dark-390x844.png`.
- Notificaciones: `artifacts/design-system-2026-12-17/notificaciones-despues.png`.

## Limitaciones

- Chrome fue automatizado en modo headless porque el escritorio compartido no estaba disponible.
- Las cuentas persistidas `facturacion`, `almacen` y `creditos` continúan con el problema de credenciales ya documentado; no se restablecieron.
- Los estados internos que requieren archivos Retail específicos o ejecutar una operación comercial no se abrieron para evitar mutaciones. Sus contenedores y componentes compartidos sí quedaron cubiertos por el sistema central.
