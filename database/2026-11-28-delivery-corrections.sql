SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;

IF COL_LENGTH(N'dbo.OrderCorrectionRequests',N'OriginalItemsJson') IS NULL
    ALTER TABLE dbo.OrderCorrectionRequests ADD OriginalItemsJson nvarchar(max) NULL;
EXEC(N'UPDATE dbo.OrderCorrectionRequests SET OriginalItemsJson=ProposedItemsJson WHERE OriginalItemsJson IS NULL;');
IF EXISTS(SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.OrderCorrectionRequests') AND name=N'OriginalItemsJson' AND is_nullable=1)
    EXEC(N'ALTER TABLE dbo.OrderCorrectionRequests ALTER COLUMN OriginalItemsJson nvarchar(max) NOT NULL;');
IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.OrderCorrectionRequests') AND name=N'CK_OrderCorrectionRequests_OriginalJson')
    EXEC(N'ALTER TABLE dbo.OrderCorrectionRequests ADD CONSTRAINT CK_OrderCorrectionRequests_OriginalJson CHECK(ISJSON(OriginalItemsJson)=1);');

IF OBJECT_ID(N'dbo.OrderDeliveryRejections',N'U') IS NULL
BEGIN
    CREATE TABLE dbo.OrderDeliveryRejections(
        Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_OrderDeliveryRejections PRIMARY KEY,
        OrderId int NOT NULL,RejectedByUserId int NOT NULL,Reason nvarchar(500) NOT NULL,
        CreatedAt datetime2(0) NOT NULL CONSTRAINT DF_OrderDeliveryRejections_CreatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_OrderDeliveryRejections_Order FOREIGN KEY(OrderId) REFERENCES dbo.Orders(Id),
        CONSTRAINT FK_OrderDeliveryRejections_User FOREIGN KEY(RejectedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT CK_OrderDeliveryRejections_Reason CHECK(LEN(LTRIM(RTRIM(Reason)))>=3)
    );
END;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.OrderDeliveryRejections') AND name=N'IX_OrderDeliveryRejections_Order')
    EXEC(N'CREATE INDEX IX_OrderDeliveryRejections_Order ON dbo.OrderDeliveryRejections(OrderId,CreatedAt DESC);');

DECLARE @fulfillmentChecks nvarchar(max)=N'';
SELECT @fulfillmentChecks=@fulfillmentChecks+N'ALTER TABLE dbo.Orders DROP CONSTRAINT '+QUOTENAME(cc.name)+N';'
FROM sys.check_constraints cc WHERE cc.parent_object_id=OBJECT_ID(N'dbo.Orders') AND cc.definition LIKE N'%FulfillmentStatus%';
IF LEN(@fulfillmentChecks)>0 EXEC sp_executesql @fulfillmentChecks;
IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Orders') AND name=N'CK_Orders_FulfillmentStatus_v2')
    ALTER TABLE dbo.Orders ADD CONSTRAINT CK_Orders_FulfillmentStatus_v2 CHECK(FulfillmentStatus IN('AwaitingBilling','Billed','Picking','Ready','InTransit','Delivered','DeliveryRejected'));

COMMIT;
