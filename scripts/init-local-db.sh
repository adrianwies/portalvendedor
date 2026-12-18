#!/usr/bin/env bash
set -euo pipefail
SQLCMD="/opt/mssql-tools18/bin/sqlcmd -I"
SERVER=db
DATABASE=APLICACION_CONTA_DESARROLLO
"$SQLCMD" -S "$SERVER" -U sa -P "$LOCAL_DB_PASSWORD" -C -b -d master -Q "IF DB_ID(N'$DATABASE') IS NULL CREATE DATABASE [$DATABASE];"
for script in /database/demo-schema.sql /database/2026-11-18-notifications.sql /database/2026-11-19-order-units.sql /database/2026-11-20-stock-perseo-total.sql /database/2026-11-21-stock-current-catalog.sql /database/demo-seed.sql /database/2026-11-22-fulfillment.sql /database/2026-11-23-fulfillment-notifications.sql /database/2026-11-25-invoices-rejections.sql /database/2026-11-26-approval-workflow.sql /database/2026-11-27-order-corrections.sql /database/2026-11-28-delivery-corrections.sql /database/2026-11-29-mixed-order-quantities.sql /database/2026-11-30-seller-correction-flow.sql /database/2026-12-01-delivery-evidence.sql /database/2026-12-02-user-profile.sql /database/2026-12-03-notification-settings.sql /database/2026-12-04-private-document-storage.sql /database/2026-12-05-unmet-demand.sql /database/2026-12-06-correction-demand.sql /database/2026-12-07-monthly-sales-tracking.sql /database/2026-12-08-sales-tracking-groups.sql /database/2026-12-09-repair-sales-tracking-groups.sql /database/2026-12-11-historical-client-attribution-2025.sql /database/2026-12-12-retail-order-import.sql /database/2026-12-13-retail-multi-equivalence.sql /database/2026-12-15-retail-batch-issuance.sql /database/2026-12-15-retail-demand-trace.sql /database/order-sale-conditions-and-province.sql /database/commercial-portfolio.sql /database/2026-12-15-portfolio-permissions.sql /database/commercial-sales-codes.sql /database/commercial-association-audit.sql /database/commercial-tracking-layout.sql /database/historical-order-references.sql; do
  echo "Aplicando $(basename "$script")..."
  "$SQLCMD" -S "$SERVER" -U sa -P "$LOCAL_DB_PASSWORD" -C -b -d "$DATABASE" -i "$script"
done
echo "Base local $DATABASE preparada correctamente."
