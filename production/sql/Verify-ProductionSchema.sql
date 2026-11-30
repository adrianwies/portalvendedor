SET NOCOUNT ON;
IF OBJECT_ID(N'dbo.UnmetDemand',N'U') IS NULL THROW 51020,'Falta dbo.UnmetDemand.',1;
IF COL_LENGTH(N'dbo.Products',N'Brand') IS NULL OR COL_LENGTH(N'dbo.Products',N'Family') IS NULL THROW 51021,'Faltan atributos de clasificación de producto.',1;
IF COL_LENGTH(N'dbo.UnmetDemand',N'Pack') IS NULL THROW 51022,'Falta el factor de conversión histórico en demanda no atendida.',1;
IF COL_LENGTH(N'dbo.OrderCorrectionRequests',N'ReasonType') IS NULL THROW 51023,'Falta el tipo de motivo en correcciones.',1;
DECLARE @missing nvarchar(max)=N'';
DECLARE @required TABLE(Name sysname NOT NULL PRIMARY KEY);
INSERT @required(Name) VALUES
('DataProtectionKeys'),('Users'),('Products'),('Sellers'),('Clients'),('UserSellerCodes'),('Orders'),('OrderItems'),
('Notifications'),('NotificationReads'),('NotificationRecipients'),('NotificationPreferences'),('PushDevices'),
('NotificationDeliveries'),('OrderApprovals'),('OrderFulfillmentEvents'),('OrderInvoices'),('OrderRejections'),
('OrderApprovalEvents'),('OrderItemChanges'),('OrderCorrectionRequests'),('OrderDeliveryRejections'),
('OrderDeliveryEvidence'),('NotificationUserSettings'),('SalesTrackingPeriods'),('SalesTrackingGroups'),
('SalesTrackingGroupCodes'),('SalesTrackingGroupEntries'),('SalesTrackingGroupAudit');
SELECT @missing=STRING_AGG(QUOTENAME(r.Name),N', ')
FROM @required r
WHERE OBJECT_ID(N'dbo.'+r.Name,N'U') IS NULL;
IF @missing<>N'' THROW 51020,@missing,1;
IF COL_LENGTH(N'dbo.OrderInvoices',N'StoragePath') IS NULL THROW 51021,'Falta OrderInvoices.StoragePath.',1;
IF COL_LENGTH(N'dbo.OrderDeliveryEvidence',N'StoragePath') IS NULL THROW 51022,'Falta OrderDeliveryEvidence.StoragePath.',1;
IF COL_LENGTH(N'dbo.Users',N'NormalizedUserName') IS NULL THROW 51023,'Falta Users.NormalizedUserName.',1;
IF DATABASEPROPERTYEX(DB_NAME(),N'Recovery')<>N'FULL' THROW 51024,'La base no está en recuperación FULL.',1;
SELECT DB_NAME() AS DatabaseName,
       CAST(SERVERPROPERTY('ServerName') AS nvarchar(128)) AS ServerName,
       CAST(SERVERPROPERTY('Edition') AS nvarchar(128)) AS Edition,
       DATABASEPROPERTYEX(DB_NAME(),N'Recovery') AS RecoveryModel,
       (SELECT COUNT(*) FROM sys.tables WHERE is_ms_shipped=0) AS ApplicationTables,
       (SELECT COUNT(*) FROM dbo.Users) AS Users,
       (SELECT COUNT(*) FROM dbo.Orders) AS Orders;
