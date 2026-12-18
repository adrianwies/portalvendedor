# Inventario de navegación previo a la reorganización

Registro de referencia realizado antes de modificar la arquitectura de información. No describe permisos nuevos; documenta la interfaz y las autorizaciones existentes.

| Funcionalidad | Vista/componente actual | API existente | Acceso actual |
|---|---|---|---|
| Inicio e indicadores | `ReportingDashboard` | `/api/reports/*` | Todos los roles autenticados; datos filtrados por backend |
| Seguimiento mensual | `MonthlySalesTracking` dentro de Inicio | `/api/reports/sales-tracking*` | Autenticado; edición según permisos devueltos por API |
| Pedidos manuales e historial | `OrdersModule` | `/api/orders`, `/api/workflow/orders/*` | Admin/Seller crean; Approver aprueba; Billing factura; Warehouse despacha |
| Importación Retail | `RetailOrderImport` desde Pedidos | `/api/retail-import/*` | Admin/Seller según cada acción existente |
| Demanda no atendida | `UnmetDemandReport` | `/api/reports/unmet-demand` | Admin/Seller |
| Clientes | `ClientsModule` | `/api/clients` | Admin/Seller consultan; mutaciones restringidas por API |
| Vendedores | `SellersModule` | `/api/sellers` | Admin |
| Usuarios y permisos | `UsersModule` | `/api/workflow/users*`, `/api/users*` | Admin |
| Stock | `StockModule` | `/api/stock/*` | Admin/Seller consultan; Admin importa |
| Distribución de clientes | `CommercialPortfolio` | `/api/commercial-portfolio/*` | Permisos específicos `Read/Transfer/Import/Confirm/Reverse` |
| Códigos y canales comerciales | `SalesCodeConfiguration` | `/api/reports/sales-tracking/groups` | Admin |
| Configuración Retail | `RetailSettingsPanel` | `/api/retail-import/*` | Admin para mutaciones |
| Histórico comercial | `CommercialHistoricalSettings` | `/api/commercial-historical/*` | Admin |
| Diseño del seguimiento | `CommercialTrackingLayout` | `/api/commercial-tracking-layout/*` | Admin |
| Respaldos y mantenimiento | `BackupMaintenance` | `/api/backup/*` | Admin |
| Integraciones | `SettingsModule` | Lectura de configuración existente | Antes visible desde Configuración general |
| Mi cuenta | `AccountProfile` | `/api/account/profile` | Usuario autenticado |
| Notificaciones | `NotificationSettingsPanel` | `/api/notifications/*` | Usuario autenticado |
| Dispositivos | `DevicesSettingsPanel` | `/api/notifications/devices*` | Usuario autenticado |
| Privacidad | `PrivacySettingsPanel` | `/api/notifications/settings` | Usuario autenticado |
| Apariencia | `AppearanceSettingsPanel` | Preferencia local existente | Usuario autenticado |
| Seguridad | sección `security` | `/api/auth/logout` | Usuario autenticado |

## Diferencias que deben conservarse

- **Códigos autorizados para una cuenta:** relación `UserSellerCodes`, gestionada al editar una cuenta en `UsersModule`.
- **Asignación comercial de códigos:** grupos y canales del seguimiento, gestionados por `SalesCodeConfiguration`.
- **Código comercial del local Retail:** identificación contextual de una orden/local importado, gestionada dentro del flujo Retail.

## Estructura anterior

- Barra principal: Inicio, Órdenes de pedido, Demanda no atendida, Clientes, Vendedores, Usuarios y Stock.
- Icono Configuración: mezcla preferencias personales, cartera, Retail, histórico, seguimiento, integraciones y mantenimiento.
- Inicio: incluye una segunda navegación analítica y el acceso a Seguimiento mensual.

## Restricciones de conservación

- No cambiar endpoints, contratos, autorización ni reglas de negocio.
- No alterar componentes internos de Pedidos, Retail, Seguimiento mensual o Distribución de clientes.
- Los accesos contextuales deben abrir el mismo componente principal.
