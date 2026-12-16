SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.SalesTrackingGroups','SellerUserId') IS NULL
    ALTER TABLE dbo.SalesTrackingGroups ADD SellerUserId int NULL
        CONSTRAINT FK_SalesTrackingGroups_SellerUser REFERENCES dbo.Users(Id);
IF COL_LENGTH('dbo.SalesTrackingGroupCodes','IsExplicit') IS NULL
BEGIN
    ALTER TABLE dbo.SalesTrackingGroupCodes ALTER COLUMN GroupId int NULL;
    ALTER TABLE dbo.SalesTrackingGroupCodes ADD IsExplicit bit NOT NULL
        CONSTRAINT DF_SalesTrackingGroupCodes_IsExplicit DEFAULT(0);
END;
GO
UPDATE g SET SellerUserId=u.Id
FROM dbo.SalesTrackingGroups g JOIN dbo.Users u ON u.UserName=g.Name AND u.Role='Seller'
WHERE g.SellerUserId IS NULL AND UPPER(TRIM(g.Name)) NOT IN ('RETAIL','AUTOSERVICIOS','OFICINA','OTROS')
AND NOT EXISTS(SELECT 1 FROM dbo.SalesTrackingGroups other WHERE other.SellerUserId=u.Id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.SalesTrackingGroups') AND name='UX_SalesTrackingGroups_SellerUser')
    CREATE UNIQUE INDEX UX_SalesTrackingGroups_SellerUser ON dbo.SalesTrackingGroups(SellerUserId) WHERE SellerUserId IS NOT NULL;
IF NOT EXISTS(SELECT 1 FROM dbo.SalesTrackingGroups WHERE Active=1 AND UPPER(TRIM(Name)) IN ('RETAIL','AUTOSERVICIOS'))
BEGIN
    IF EXISTS(SELECT 1 FROM dbo.SalesTrackingGroups WHERE Name='RETAIL')
        UPDATE dbo.SalesTrackingGroups SET Active=1,GroupType='Retail' WHERE Name='RETAIL';
    ELSE INSERT dbo.SalesTrackingGroups(Name,GroupType) VALUES('RETAIL','Retail');
END;
IF NOT EXISTS(SELECT 1 FROM dbo.SalesTrackingGroups WHERE Name='OFICINA')
    INSERT dbo.SalesTrackingGroups(Name,GroupType) VALUES('OFICINA','Seller');
ELSE UPDATE dbo.SalesTrackingGroups SET Active=1 WHERE Name='OFICINA' AND Active=0;

IF OBJECT_ID('dbo.CommercialHistoricalBatchAttribution','U') IS NULL
CREATE TABLE dbo.CommercialHistoricalBatchAttribution(
    SourceDataset varchar(80) NOT NULL,
    SourceRow int NOT NULL,
    FixedColumnKey varchar(40) NULL,
    PortfolioUserId int NULL REFERENCES dbo.Users(Id),
    ApplyFixedInOriginal bit NOT NULL,
    CONSTRAINT PK_CommercialHistoricalBatchAttribution PRIMARY KEY(SourceDataset,SourceRow),
    CONSTRAINT FK_CommercialHistoricalBatchAttribution_Line FOREIGN KEY(SourceDataset,SourceRow)
        REFERENCES dbo.HistoricalSalesLines(SourceDataset,SourceRow)
);
GO

-- Keep immutable origin metadata apart from the imported sales and the portfolio ledger.
IF OBJECT_ID('dbo.CommercialHistoricalOrigin','U') IS NULL
CREATE TABLE dbo.CommercialHistoricalOrigin(
    SourceDataset varchar(80) NOT NULL,
    SourceRow int NOT NULL,
    ClientId int NULL,
    SellerUserId int NULL,
    Channel varchar(20) NULL,
    CONSTRAINT PK_CommercialHistoricalOrigin PRIMARY KEY(SourceDataset,SourceRow),
    CONSTRAINT FK_CommercialHistoricalOrigin_Line FOREIGN KEY(SourceDataset,SourceRow)
        REFERENCES dbo.HistoricalSalesLines(SourceDataset,SourceRow) ON DELETE CASCADE
);
IF OBJECT_ID('dbo.CommercialDeliveredOrderOrigin','U') IS NULL
CREATE TABLE dbo.CommercialDeliveredOrderOrigin(
    OrderId int NOT NULL PRIMARY KEY REFERENCES dbo.Orders(Id) ON DELETE CASCADE,
    SellerUserId int NULL,
    Channel varchar(20) NULL
);
ELSE IF COL_LENGTH('dbo.CommercialDeliveredOrderOrigin','SellerUserId') IS NULL
    ALTER TABLE dbo.CommercialDeliveredOrderOrigin ADD SellerUserId int NULL;
GO
CREATE OR ALTER VIEW dbo.vw_CommercialCodeOwnership AS
SELECT s.Code,l.UserId,g.SellerUserId GroupSellerId,
    CASE UPPER(TRIM(g.Name)) WHEN 'RETAIL' THEN 'AUTOSERVICIOS'
        WHEN 'AUTOSERVICIOS' THEN 'AUTOSERVICIOS' WHEN 'OFICINA' THEN 'OFICINA'
        WHEN 'OTROS' THEN 'OTROS' END Channel,
    ISNULL(gc.IsExplicit,0) IsExplicit
FROM dbo.Sellers s
LEFT JOIN (SELECT SellerCode,MIN(UserId) UserId FROM dbo.UserSellerCodes
    GROUP BY SellerCode HAVING COUNT(DISTINCT UserId)=1) l ON l.SellerCode=s.Code
LEFT JOIN dbo.SalesTrackingGroupCodes gc ON gc.SellerCode=s.Code
LEFT JOIN dbo.SalesTrackingGroups g ON g.Id=gc.GroupId AND g.Active=1;
GO
CREATE OR ALTER TRIGGER dbo.tr_CommercialHistoricalOrigin ON dbo.HistoricalSalesLines AFTER INSERT AS
BEGIN
    SET NOCOUNT ON;
    INSERT dbo.CommercialHistoricalOrigin(SourceDataset,SourceRow,ClientId,SellerUserId,Channel)
    SELECT i.SourceDataset,i.SourceRow,COALESCE(c.Id,previousClient.ClientId),COALESCE(recorded.UserId,k.UserId),k.Channel
    FROM inserted i LEFT JOIN dbo.Clients c ON c.Code=i.ClientCode
    LEFT JOIN dbo.vw_CommercialCodeOwnership k ON k.Code=i.SellerCode
    OUTER APPLY (
        SELECT MIN(x.ClientId) ClientId
        FROM dbo.HistoricalSalesLines h
        JOIN dbo.CommercialHistoricalOrigin x ON x.SourceDataset=h.SourceDataset AND x.SourceRow=h.SourceRow
        WHERE c.Id IS NULL AND h.ClientCode=i.ClientCode
        HAVING COUNT(DISTINCT x.ClientId)=1
    ) previousClient
    OUTER APPLY (
        SELECT MIN(u.Id) UserId FROM dbo.Users u
        WHERE u.Role='Seller' AND u.UserName COLLATE Latin1_General_100_CI_AI
            =TRIM(i.SellerDescription) COLLATE Latin1_General_100_CI_AI
        HAVING COUNT(*)=1
    ) recorded;
END;
GO
CREATE OR ALTER TRIGGER dbo.tr_CommercialDeliveredOrderOrigin ON dbo.OrderFulfillmentEvents AFTER INSERT,UPDATE AS
BEGIN
    SET NOCOUNT ON;
    INSERT dbo.CommercialDeliveredOrderOrigin(OrderId,SellerUserId,Channel)
    SELECT DISTINCT o.Id,COALESCE(seller.Id,k.UserId),k.Channel
    FROM inserted i JOIN dbo.Orders o ON o.Id=i.OrderId
    LEFT JOIN dbo.Users seller ON seller.Id=o.SellerId AND seller.Role='Seller'
    LEFT JOIN dbo.vw_CommercialCodeOwnership k ON k.Code=o.SellerCode
    WHERE i.Status='Delivered' AND NOT EXISTS(
        SELECT 1 FROM dbo.CommercialDeliveredOrderOrigin x WITH(UPDLOCK,HOLDLOCK) WHERE x.OrderId=o.Id);
END;
GO
INSERT dbo.CommercialHistoricalOrigin(SourceDataset,SourceRow,ClientId,SellerUserId,Channel)
SELECT h.SourceDataset,h.SourceRow,c.Id,COALESCE(recorded.UserId,k.UserId),k.Channel
FROM dbo.HistoricalSalesLines h LEFT JOIN dbo.Clients c ON c.Code=h.ClientCode
LEFT JOIN dbo.vw_CommercialCodeOwnership k ON k.Code=h.SellerCode
OUTER APPLY (
    SELECT MIN(u.Id) UserId FROM dbo.Users u
    WHERE u.Role='Seller' AND u.UserName COLLATE Latin1_General_100_CI_AI
        =TRIM(h.SellerDescription) COLLATE Latin1_General_100_CI_AI
    HAVING COUNT(*)=1
) recorded
WHERE NOT EXISTS(SELECT 1 FROM dbo.CommercialHistoricalOrigin x WHERE x.SourceDataset=h.SourceDataset AND x.SourceRow=h.SourceRow);
INSERT dbo.CommercialDeliveredOrderOrigin(OrderId,SellerUserId,Channel)
SELECT o.Id,COALESCE(seller.Id,k.UserId),k.Channel FROM dbo.Orders o
LEFT JOIN dbo.Users seller ON seller.Id=o.SellerId AND seller.Role='Seller'
LEFT JOIN dbo.vw_CommercialCodeOwnership k ON k.Code=o.SellerCode
WHERE EXISTS(SELECT 1 FROM dbo.OrderFulfillmentEvents e WHERE e.OrderId=o.Id AND e.Status='Delivered')
AND NOT EXISTS(SELECT 1 FROM dbo.CommercialDeliveredOrderOrigin x WHERE x.OrderId=o.Id);
GO
CREATE OR ALTER FUNCTION dbo.fn_CommercialProtectedColumn(@category nvarchar(100),@channel varchar(20),@fixed varchar(40))
RETURNS TABLE AS RETURN
SELECT CASE
    WHEN @channel='OFICINA' OR @category='OFICINA' OR @fixed='BRAND:OFICINA' THEN 'BRAND:OFICINA'
    WHEN @category IN ('ALIMENTOS','LIMPIEZA') THEN CONCAT('BRAND:',@category)
    WHEN @category='LICORES' AND (@channel='AUTOSERVICIOS' OR @fixed='BRAND:AUTOSERVICIOS') THEN 'BRAND:AUTOSERVICIOS'
END ColumnKey;
GO

CREATE OR ALTER FUNCTION dbo.fn_CommercialHistorical(@from date,@until date,@asOf date,@original bit,@changes nvarchar(max))
RETURNS TABLE AS RETURN
WITH portfolio AS (
    SELECT p.ClientId,p.ClientCode,CASE WHEN a.ClientId IS NULL THEN p.SellerUserId ELSE a.SellerUserId END SellerUserId,
        CASE WHEN a.ClientId IS NOT NULL OR p.AssignmentOperationId IS NOT NULL OR p.SellerUserId IS NOT NULL THEN 1 ELSE 0 END HasAssignment
    FROM dbo.fn_CommercialPortfolio(@asOf) p
    LEFT JOIN OPENJSON(@changes) WITH(ClientId int '$.clientId',SellerUserId int '$.sellerUserId') a
        ON @changes<>N'[]' AND a.ClientId=p.ClientId
)
SELECT h.SourceDataset,h.SourceRow,h.SaleAtLocal,h.InvoiceNumber,h.ClientCode,h.ClientName,
    h.ProductCode,h.ProductDescription,h.SellerCode OriginalSellerCode,h.SellerDescription OriginalSellerName,
    h.AmountPEN Amount, area.Category, origin.SellerUserId OriginalUserId,
    CASE WHEN transfer.Eligible=1 THEN
        CASE WHEN p.HasAssignment=1 THEN p.SellerUserId ELSE ba.PortfolioUserId END END PortfolioUserId,
    CASE
        WHEN protected.ColumnKey IS NOT NULL THEN protected.ColumnKey
        WHEN transfer.Eligible=1 AND p.HasAssignment=1
            THEN CASE WHEN p.SellerUserId IS NULL THEN 'UNASSIGNED' ELSE CONCAT('USER:',p.SellerUserId) END
        WHEN fixed.ColumnKey<>'BRAND:AUTOSERVICIOS' AND (@original=1 OR fixed.ColumnKey<>'BRAND:OTROS') THEN fixed.ColumnKey
        WHEN area.Category='OTROS' THEN 'BRAND:OTROS'
        WHEN area.Category<>'LICORES' THEN 'UNCLASSIFIED'
        WHEN @original=0 AND ba.PortfolioUserId IS NOT NULL THEN CONCAT('USER:',ba.PortfolioUserId)
        WHEN @original=0 AND ownership.GroupSellerId IS NOT NULL THEN CONCAT('USER:',ownership.GroupSellerId)
        WHEN @original=0 AND ownership.UserId IS NOT NULL AND ownership.IsExplicit=0 THEN CONCAT('USER:',ownership.UserId)
        WHEN channel.Code='OTROS' OR fixed.ColumnKey='BRAND:OTROS' THEN 'BRAND:OTROS'
        WHEN @original=1 AND origin.SellerUserId IS NOT NULL THEN CONCAT('USER:',origin.SellerUserId)
        ELSE 'UNASSIGNED'
    END ColumnKey,
    p.ClientId PortfolioClientId, transfer.Eligible PortfolioTransferEligible
FROM dbo.vw_CommercialEffectiveHistorical h
LEFT JOIN dbo.CommercialHistoricalBatchAttribution ba ON ba.SourceDataset=h.SourceDataset AND ba.SourceRow=h.SourceRow
LEFT JOIN dbo.CommercialHistoricalOrigin origin ON origin.SourceDataset=h.SourceDataset AND origin.SourceRow=h.SourceRow
LEFT JOIN dbo.Clients matched ON origin.ClientId IS NULL AND matched.Code=h.ClientCode
LEFT JOIN portfolio p ON p.ClientId=COALESCE(origin.ClientId,matched.Id)
LEFT JOIN dbo.vw_CommercialCodeOwnership ownership ON ownership.Code=h.SellerCode
CROSS APPLY (VALUES (UPPER(TRIM(ISNULL(h.CategoryGroup,''))))) raw(Code)
OUTER APPLY (
    SELECT TOP (1) v.TargetCategory FROM dbo.CommercialClassificationRules v
    WHERE v.SourceCategory=raw.Code AND v.SellerCode=h.SellerCode ORDER BY v.Id DESC
) exactRule
OUTER APPLY (
    SELECT TOP (1) v.TargetCategory FROM dbo.CommercialClassificationRules v
    WHERE v.SourceCategory=raw.Code AND v.SellerCode='' ORDER BY v.Id DESC
) categoryRule
CROSS APPLY (VALUES (COALESCE(exactRule.TargetCategory,categoryRule.TargetCategory,
    CASE raw.Code WHEN 'MENAJE' THEN 'ALIMENTOS' WHEN 'ART.LIMPIEZA' THEN 'LIMPIEZA' ELSE raw.Code END))) area(Category)
CROSS APPLY (VALUES (CASE WHEN @original=1 THEN origin.Channel ELSE ownership.Channel END)) channel(Code)
-- A saved code override takes precedence in the live view; original attribution retains the batch decisions.
CROSS APPLY (VALUES(CASE WHEN (ISNULL(ownership.IsExplicit,0)=0 OR @original=1)
    AND (ba.ApplyFixedInOriginal=1 OR @original=0) THEN ba.FixedColumnKey END)) fixed(ColumnKey)
CROSS APPLY dbo.fn_CommercialProtectedColumn(area.Category,channel.Code,fixed.ColumnKey) protected
CROSS APPLY (VALUES(CONVERT(bit,CASE WHEN @original=0 AND area.Category='LICORES'
    AND protected.ColumnKey IS NULL
    THEN 1 ELSE 0 END))) transfer(Eligible)
WHERE h.SaleAtLocal>=@from AND h.SaleAtLocal<@until;
GO

CREATE OR ALTER FUNCTION dbo.fn_CommercialMovements(@from date,@until date,@asOf date,@original bit)
RETURNS TABLE AS RETURN
WITH delivered AS (
    SELECT o.Id,o.SellerCode,o.ClientId,o.Number,MIN(e.CreatedAt) DeliveredAt
    FROM dbo.Orders o JOIN dbo.OrderFulfillmentEvents e ON e.OrderId=o.Id AND e.Status='Delivered'
    WHERE o.Status='Accepted' AND o.SaleCondition='Sale'
    GROUP BY o.Id,o.SellerCode,o.ClientId,o.Number
), activeOrders AS (
    SELECT d.*,DATEADD(hour,-5,d.DeliveredAt) SaleAtLocal
    FROM delivered d
    WHERE d.DeliveredAt>=DATEADD(hour,5,CONVERT(datetime2,@from))
      AND d.DeliveredAt<DATEADD(hour,5,CONVERT(datetime2,@until))
      AND NOT EXISTS (
          SELECT 1 FROM dbo.OrderInvoices oi JOIN dbo.vw_CommercialEffectiveHistorical h
            ON UPPER(TRIM(h.InvoiceNumber))=UPPER(TRIM(oi.InvoiceNumber))
          WHERE oi.OrderId=d.Id AND oi.Status='Active'
          AND h.SourceYear=YEAR(DATEADD(hour,-5,d.DeliveredAt))
      )
      AND NOT EXISTS (
          SELECT 1 FROM dbo.HistoricalSalesLines h WHERE h.SourceYear=YEAR(DATEADD(hour,-5,d.DeliveredAt))
            AND h.SourceMonth=MONTH(DATEADD(hour,-5,d.DeliveredAt))
            AND NOT EXISTS (SELECT 1 FROM dbo.CommercialHistoricalMovementVersions v
                            WHERE v.SourceDataset=h.SourceDataset AND v.SourceRow=h.SourceRow)
      )
)
SELECT SourceDataset,CONVERT(bigint,SourceRow) SourceRow,SaleAtLocal,InvoiceNumber,ClientCode,ClientName,
    ProductCode,ProductDescription,OriginalSellerCode,OriginalSellerName,Amount,Category,OriginalUserId,PortfolioUserId,ColumnKey,
    PortfolioClientId,PortfolioTransferEligible
FROM dbo.fn_CommercialHistorical(@from,@until,@asOf,@original,N'[]')
UNION ALL
SELECT 'PEDIDOS',CONVERT(bigint,i.Id),d.SaleAtLocal,d.Number,c.Code,c.Name,i.ProductCode,p.Description,
    d.SellerCode,originalUser.UserName,CAST(i.Quantity*i.UnitPrice AS decimal(19,2)),category.Code,origin.SellerUserId,
    CASE WHEN transfer.Eligible=1 THEN a.SellerUserId END,
    CASE
      WHEN protected.ColumnKey IS NOT NULL THEN protected.ColumnKey
      WHEN transfer.Eligible=1 AND (a.AssignmentOperationId IS NOT NULL OR a.SellerUserId IS NOT NULL)
          THEN CASE WHEN a.SellerUserId IS NULL THEN 'UNASSIGNED' ELSE CONCAT('USER:',a.SellerUserId) END
      WHEN category.Code='OTROS' THEN 'BRAND:OTROS'
      WHEN category.Code<>'LICORES' THEN 'UNCLASSIFIED'
      WHEN @original=0 AND ownership.GroupSellerId IS NOT NULL THEN CONCAT('USER:',ownership.GroupSellerId)
      WHEN @original=0 AND ownership.UserId IS NOT NULL AND ownership.IsExplicit=0 THEN CONCAT('USER:',ownership.UserId)
      WHEN channel.Code='OTROS' THEN 'BRAND:OTROS'
      WHEN @original=1 AND origin.SellerUserId IS NOT NULL THEN CONCAT('USER:',origin.SellerUserId)
      ELSE 'UNASSIGNED'
    END,d.ClientId,transfer.Eligible
FROM activeOrders d JOIN dbo.Clients c ON c.Id=d.ClientId JOIN dbo.OrderItems i ON i.OrderId=d.Id
JOIN dbo.Products p ON p.Code=i.ProductCode
LEFT JOIN dbo.CommercialDeliveredOrderOrigin origin ON origin.OrderId=d.Id
LEFT JOIN dbo.Users originalUser ON originalUser.Id=origin.SellerUserId
LEFT JOIN dbo.fn_CommercialPortfolio(@asOf) a ON a.ClientId=d.ClientId
LEFT JOIN dbo.vw_CommercialCodeOwnership ownership ON ownership.Code=d.SellerCode
CROSS APPLY (VALUES (UPPER(TRIM(ISNULL(p.Brand,''))),UPPER(TRIM(ISNULL(p.Family,''))))) product(Brand,Family)
CROSS APPLY (VALUES (CASE
    WHEN product.Brand IN ('LICORES','ALIMENTOS','MENAJE','LIMPIEZA','ART.LIMPIEZA') THEN product.Brand
    WHEN product.Family IN ('LICORES','ALIMENTOS','MENAJE','LIMPIEZA','ART.LIMPIEZA') THEN product.Family
    ELSE COALESCE(NULLIF(product.Brand,''),product.Family)
END)) raw(Code)
OUTER APPLY (
    SELECT TOP (1) v.TargetCategory FROM dbo.CommercialClassificationRules v
    WHERE v.SourceCategory=raw.Code AND v.SellerCode=d.SellerCode ORDER BY v.Id DESC
) exactRule
OUTER APPLY (
    SELECT TOP (1) v.TargetCategory FROM dbo.CommercialClassificationRules v
    WHERE v.SourceCategory=raw.Code AND v.SellerCode='' ORDER BY v.Id DESC
) generalRule
CROSS APPLY (VALUES (COALESCE(exactRule.TargetCategory,generalRule.TargetCategory,
    CASE raw.Code WHEN 'MENAJE' THEN 'ALIMENTOS' WHEN 'ART.LIMPIEZA' THEN 'LIMPIEZA' ELSE raw.Code END))) category(Code)
CROSS APPLY (VALUES(CASE WHEN @original=1 THEN origin.Channel ELSE ownership.Channel END)) channel(Code)
CROSS APPLY dbo.fn_CommercialProtectedColumn(category.Code,channel.Code,NULL) protected
CROSS APPLY (VALUES(CONVERT(bit,CASE WHEN @original=0 AND category.Code='LICORES'
    AND protected.ColumnKey IS NULL THEN 1 ELSE 0 END))) transfer(Eligible);
GO
COMMIT TRANSACTION;
