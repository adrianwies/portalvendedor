# Airy Design System

## Identidad

Airy utiliza la identidad corporativa vigente de LC Group: logotipo actual, azul de acción `#0879b7`, azul marino `#123a58` y cian complementario `#0ba3ce`. La referencia visual y tipográfica es **Órdenes de pedido**; Distribución de clientes es la referencia complementaria para organización y densidad.

La interfaz busca claridad de aplicación empresarial moderna: superficies discretas, jerarquía breve, densidad cómoda y una acción principal reconocible. No se crean identidades diferentes por módulo.

## Arquitectura de estilos

1. `airy-tokens.css`: tokens base, semánticos, temas y compatibilidad con variables históricas.
2. `airy-components.css`: primitivas visuales compartidas y patrones reutilizables.
3. CSS de cada módulo: comportamiento y excepciones específicas, nunca una nueva identidad.

Los archivos centrales se cargan al final de la cascada desde `src.tsx`. Una excepción local solo se justifica cuando expresa estructura especializada, por ejemplo la matriz de Seguimiento mensual.

## Tipografía

Familia: `Inter, system-ui, -apple-system, "Segoe UI", sans-serif`, ya utilizada por Órdenes de pedido.

| Token | Tamaño | Uso |
|---|---:|---|
| `--font-size-2xs` | 9.5 px | Eyebrows y metadatos mínimos |
| `--font-size-xs` | 10.5 px | Encabezados de tabla, auxiliares y fechas |
| `--font-size-sm` | 11.5 px | Texto de tabla y etiquetas |
| `--font-size-md` | 12 px | Texto general e inputs |
| `--font-size-lg` | 13 px | Títulos de tarjeta/panel |
| `--font-size-xl` | 16 px | Indicadores y énfasis |
| `--font-size-title-sm` | 18 px | Títulos compactos |
| `--font-size-title-mobile` | 19 px | Títulos de página en móvil |
| `--font-size-title-md` | 20 px | Títulos de modal |
| `--font-size-title-lg` | 23 px | Títulos de página |

Pesos permitidos: 400, 600, 700 y 800. No reducir texto para resolver falta de espacio: reorganizar contenido o permitir salto de línea.

## Color semántico

- Acción y foco: `--lc-blue`.
- Texto: `--text-strong`, `--text`, `--text-muted`, `--text-disabled`.
- Superficies: `--surface-page`, `--surface`, `--surface-subtle`, `--surface-raised`.
- Límites: `--border`, `--border-subtle`.
- Estados: pares `--color-success|warning|danger|info` y sus fondos.

Los temas claro y oscuro comparten dimensiones y componentes; solo cambian tokens semánticos. Ningún estado depende únicamente del color: debe incluir texto, icono o ambos.

## Espaciado y dimensiones

La escala usa múltiplos de 4 px: `--space-1` a `--space-10`. Márgenes de página: `--page-gutter`; separación vertical: `--page-block`. Controles estándar: 40 px; compacto: 32 px; destacado: 44 px.

Anchos modales:

- Confirmación: `--modal-confirm` (448 px).
- Formulario compacto: `--modal-compact` (608 px).
- Formulario estándar: `--modal-standard` (768 px).
- Gestión amplia: `--modal-wide` (1120 px).

En móvil los diálogos extensos utilizan la ventana completa; se evita el desplazamiento horizontal.

## Componentes reutilizables

- Encabezado: `.module-intro` o `.entity-heading`.
- Acciones: `.primary-action`, `.secondary-action` y `.secondary`.
- Superficie: `.card`, `.summary-card`, `.settings-card`.
- Tabla: encabezado discreto, filas de 48–52 px, importes alineados a la derecha.
- Estados: `.status-pill` y variantes semánticas existentes.
- Diálogos: backdrop compartido y una de las cuatro dimensiones documentadas.
- Vacíos: icono, título breve y una sola explicación útil.
- Notificaciones: panel compacto; no leídas mediante fondo sutil y punto; toasts con icono, borde semántico y texto.

Antes de crear un componente se debe buscar una primitiva existente. Se permite conservar implementaciones técnicas diferentes cuando su comportamiento sea distinto, pero deben consumir los mismos tokens.

## Interacción y accesibilidad

- Foco visible de 2 px más anillo semántico.
- Área interactiva estándar de 40 px; 32 px solo para controles auxiliares con contexto claro.
- Escape cierra menús y diálogos cuando el flujo existente lo permite.
- Etiquetas visibles o nombres accesibles obligatorios.
- Contraste mínimo WCAG AA para texto normal.
- `prefers-reduced-motion` elimina animaciones y transiciones no esenciales.
- Zoom del navegador y tamaño base de 100 %, sin escalado artificial.

## Responsive

- Escritorio amplio: contenedor máximo de 1504 px y gutter fluido.
- Tableta/portátil: mantener densidad y permitir que barras de acciones ajusten su distribución.
- Menos de 800 px: encabezados apilados, tarjetas a una columna y diálogos amplios a pantalla completa.
- Móvil 390 px: ningún contenido principal debe depender de desplazamiento horizontal salvo tablas especializadas con control de desplazamiento visible.

## Excepciones justificadas

- Seguimiento mensual mantiene su matriz, columnas configurables y desplazamiento especializado.
- Documentos imprimibles conservan estilos aislados para A4.
- Gráficos y estados operativos pueden usar dimensiones propias cuando transmiten información que no cabe en una primitiva estándar.

Estas excepciones consumen tipografía, color, foco y superficies semánticas siempre que sea técnicamente posible.

## Verificación para nuevos desarrollos

1. Ejecutar `npm.cmd run build` en `web`.
2. Ejecutar `node tests/design-system-visual.mjs` con la aplicación local activa.
3. Comparar estilos computados de títulos, controles y tablas.
4. Verificar claro/oscuro, 1366×768 y 390×844 como mínimo.
5. No introducir nuevos colores corporativos o escalas tipográficas sin actualizar este documento y los tokens.
