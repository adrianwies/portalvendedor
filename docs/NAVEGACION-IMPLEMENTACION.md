# Reorganización de navegación Airy — 17 de diciembre de 2026

## Alcance

Cambio exclusivamente de arquitectura de información, navegación y nomenclatura. No se modificaron endpoints, contratos, base de datos, permisos, cálculos, cartera, importaciones, históricos, auditoría ni procesos internos.

## Mapa anterior y nuevo

| Antes: primer nivel | Ahora: ubicación principal |
|---|---|
| Inicio | Inicio |
| Órdenes de pedido | Pedidos > Pedidos |
| Demanda no atendida | Pedidos > Demanda no atendida |
| Clientes | Comercial > Clientes |
| Vendedores | Comercial > Vendedores |
| Usuarios | Administración > Usuarios y permisos |
| Stock | Comercial > Stock |
| Engranaje Configuración | Administración o perfil > Mi cuenta, según responsabilidad |
| Inicio > Seguimiento mensual | Comercial > Seguimiento mensual |
| Configuración > Distribución de cartera | Comercial > Distribución de clientes |
| Editor de códigos desde configuración | Comercial > Códigos y canales comerciales |

Nuevo primer nivel: **Inicio · Pedidos · Comercial · Administración**. **Mi cuenta** se abre desde el perfil.

Fase 3: el panel analítico original se trasladó a **Comercial > Análisis comercial**. Inicio es ahora un espacio operativo por rol. Como el panel anterior estaba disponible para cualquier usuario autenticado, Análisis comercial conserva ese acceso; para perfiles operativos Comercial puede contener únicamente este destino.

## Funcionalidades reubicadas y accesos consolidados

| Funcionalidad | Ubicación principal | Conservación |
|---|---|---|
| Pedidos e historial operativo | Pedidos > Pedidos | Mismo `OrdersModule` |
| Demanda no atendida | Pedidos > Demanda no atendida | Mismo reporte |
| Seguimiento mensual | Comercial > Seguimiento mensual | Mismo componente; se retiró su entrada duplicada de Inicio |
| Clientes | Comercial > Clientes | Mismo módulo |
| Distribución de clientes | Comercial > Distribución de clientes | Mismo `CommercialPortfolio`; accesos contextuales abren este destino |
| Vendedores | Comercial > Vendedores | Mismo módulo; no aparece en Administración |
| Códigos y canales comerciales | Comercial > Códigos y canales comerciales | Mismo editor y endpoints |
| Stock | Comercial > Stock | Mismo módulo y validaciones |
| Usuarios y permisos | Administración > Usuarios y permisos | Mismo módulo y autorización Admin |
| Configuración Retail | Administración > Configuración Retail | Mismos formatos, equivalencias, clientes y locales |
| Fuentes e histórico | Administración > Fuentes e histórico | Mismos procesos de importación e histórico |
| Diseño del seguimiento | Administración > Diseño del seguimiento | Misma configuración |
| Integraciones | Administración > Integraciones | Misma configuración |
| Respaldos y mantenimiento | Administración > Respaldos y mantenimiento | Mismo alcance |
| Preferencias personales | Perfil > Mi cuenta | Cuenta, notificaciones, dispositivos, apariencia, privacidad, seguridad y acerca de Airy |

## Matriz por rol

| Rol | Inicio | Pedidos | Comercial | Administración | Mi cuenta |
|---|---:|---:|---:|---:|---:|
| Administrador | Sí | Sí | Sí, completo | Sí | Sí |
| Vendedor | Sí | Sí | Seguimiento, clientes, cartera si su permiso lo permite y stock | No | Sí |
| Aprobador / Comercial / Créditos | Sí | Sí | No se expone estructura administrativa | No | Sí |
| Facturación | Sí | Sí | No | No | Sí |
| Almacén | Sí | Sí | No | No | Sí |

La visibilidad sigue derivándose de los roles y del endpoint de acceso a cartera existentes. No se creó una autorización paralela.

## Pruebas realizadas

- Compilación TypeScript y Vite: satisfactoria.
- Chrome headless: Administrador, Vendedor y Aprobador con cuentas demo reales.
- Chrome headless: Facturación y Almacén con identidad temporal interceptada solo en el contexto de prueba; sin escritura en usuarios, hashes, roles o permisos.
- Tema claro y oscuro: satisfactorio a 1440×960 y 1280×800.
- Vista móvil: satisfactoria a 390×844; submenús dentro del panel, cierre con Escape y fondo modal.
- Teclado: controles nativos, foco navegable y cierre de menús con Escape.
- Atrás del navegador: restaura el destino anterior mediante historial del shell.
- Accesos contextuales de cartera: ahora abren el único destino `Distribución de clientes`.
- Noviembre de 2026, consultado por `/api/reports/commercial-movements`: **2,985 movimientos; S/ 2,459,697.42**.
- No se ejecutaron operaciones comerciales permanentes durante estas pruebas.

Script reproducible: `tests/navigation-architecture-ui.mjs`.

## Capturas

- `artifacts/navegacion-2026-12-17/admin-claro.png`
- `artifacts/navegacion-2026-12-17/admin-oscuro.png`
- `artifacts/navegacion-2026-12-17/vendedor-movil.png`

## Limitaciones y pendientes

- Las credenciales documentadas de `facturacion` y `almacen` responden 401 en la base local persistida. Para no alterar credenciales reales ni datos se validaron mediante una identidad temporal no persistente en Playwright. El acceso real de esas dos cuentas queda pendiente de que el propietario autorice un restablecimiento local de credenciales o regenere una base demo aislada.
- Se validó el rol Aprobador con `alfredo`; la cuenta `creditos` también responde 401 y no se considera validada de forma independiente.
- La ejecución fue Chrome headless porque el escritorio Chrome compartido no estaba disponible. Las capturas provienen del ejecutable local de Google Chrome.
- Las pantallas internas no fueron rediseñadas, conforme al alcance aprobado.
