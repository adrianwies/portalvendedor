# Revisión final de consistencia del Design System

Fecha: 18 de diciembre de 2026. Alcance: estilos computados y correcciones visuales seguras en desarrollo local.

## Comprobaciones satisfactorias

- Pedidos, Clientes, Vendedores y Usuarios comparten Inter, títulos de 23 px/800/27.6 px, descripciones de 11.5 px/17.25 px, campos de 12 px y encabezados de tabla de 10.5 px/700/14.175 px.
- Pedidos y módulos de entidades comparten ahora el mismo margen exterior de 32 px a 1440 px.
- No existe desplazamiento horizontal global en las pantallas verificadas.
- Notificaciones, toasts, modales y desplegables heredan Inter y los tokens de superficie, texto y borde.
- El panel de notificaciones calcula 400 px de ancho, padding exterior 0 y filtros de 30 px/10.5 px; ya no hereda el padding genérico de `<section>`.
- Administración calcula campos de 12 px y acciones compactas de 10.5 px.
- La comprobación a escala visual 200 % mantiene el contenido sin desbordamiento global. Los textos de 10.5, 11 y 12 px conservan peso e interlineado y no se reducen para encajar.
- Los tokens corporativos permanecen exactamente en `#0879b7`, `#123a58` y `#0ba3ce` en tema claro.

## Correcciones seguras realizadas

1. Normalización explícita de Inter en Administración y preferencias de notificación.
2. Eliminación efectiva del máximo histórico de 1240 px de Pedidos para adoptar el contenedor global.
3. Neutralización del padding global que agrandaba el panel de notificaciones.
4. Normalización de los filtros de notificaciones a la variante compacta.
5. Normalización tipográfica de campos y acciones dentro de Administración.
6. Separación consistente de los toasts respecto al borde de la ventana.
7. Refuerzo de `AGENTS.md` para exigir tokens, verificación computada y justificación de cualquier excepción.

## Excepciones justificadas

- **Distribución de clientes:** buscador de 11.5 px/35 px y tabla de 12 px/44 px. Se conserva porque es una matriz operativa de selección y lectura intensiva aprobada como referencia complementaria.
- **Seguimiento mensual:** mantiene dimensiones de matriz, columnas y desplazamiento especializados.
- **Editor de pedidos:** modal amplio de gestión y campos de 36 px; conserva su densidad especializada y el comportamiento aprobado.
- **Impresión y PDF:** estilos aislados para documentos A4.
- **Retail e importaciones:** asistentes y tablas de revisión conservan estructuras específicas; reciben tokens compartidos en superficies y controles cuando no altera su flujo.

## Capas antiguas pendientes

Prioridad de migración progresiva según cantidad y alcance de `!important`:

| Módulo/capa | Situación pendiente |
|---|---|
| `settings-module.css` | Acumula múltiples rediseños históricos; migrar por sección al revisar Administración y Mi cuenta. |
| `branding.css` | Contiene tres generaciones de tema oscuro; consolidar gradualmente contra tokens semánticos. |
| `header-refined.css` | Excepciones del encabezado y cuenta; revisar junto con navegación responsive. |
| `controls-theme.css` | Fuerza botones y controles globales; es el principal motivo de excepciones temporales en componentes compartidos. |
| `fulfillment.css` | Estados operativos especializados; revisar durante el rediseño de Facturación y Almacén. |
| `responsive-filters.css` | Reglas responsive globales anteriores al sistema de gutters. |
| `retail-batch.css`, `retail-settings.css`, `retail-import-v3.css` | Migrar durante la revisión específica de Retail e importaciones. |
| `sales-tracking-elegant-matrix.css` | Excepción especializada de Seguimiento mensual. |
| `university-theme.css`, `visual-audit.css`, `airy-polish.css` | Capas de identidad anteriores; retirar declaración por declaración únicamente después de comprobar el estilo computado equivalente. |

No se recomienda una eliminación masiva: varias reglas aún protegen estados internos y responsive. Cada migración deberá sustituir el valor literal por un token, comprobar claro/oscuro y ejecutar `tests/design-system-consistency.mjs`.

## Limitación de esta ejecución

El motor Docker local no estuvo disponible. La inspección final se ejecutó sobre el frontend Vite con respuestas API temporales interceptadas y sin persistencia. Las cifras comerciales no se recalcularon en esta ejecución; permanecen cubiertas por la validación anterior de 2,985 movimientos y S/ 2,459,697.42.
