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

CREATE OR ALTER FUNCTION dbo.fn_CommercialHistorical(@from date,@until date,@asOf date,@original bit,@changes nvarchar(max))
RETURNS TABLE AS RETURN
WITH links AS (
    SELECT SellerCode,MIN(UserId) UserId FROM dbo.UserSellerCodes
    GROUP BY SellerCode HAVING COUNT(DISTINCT UserId)=1
), portfolio AS (
    SELECT p.ClientId,p.ClientCode,CASE WHEN a.ClientId IS NULL THEN p.SellerUserId ELSE a.SellerUserId END SellerUserId,
        CASE WHEN a.ClientId IS NOT NULL OR p.AssignmentOperationId IS NOT NULL THEN 1 ELSE 0 END HasAssignment
    FROM dbo.fn_CommercialPortfolio(@asOf) p
    LEFT JOIN OPENJSON(@changes) WITH(ClientId int '$.clientId',SellerUserId int '$.sellerUserId') a
        ON @changes<>N'[]' AND a.ClientId=p.ClientId
)
SELECT h.SourceDataset,h.SourceRow,h.SaleAtLocal,h.InvoiceNumber,h.ClientCode,h.ClientName,
    h.ProductCode,h.ProductDescription,h.SellerCode OriginalSellerCode,h.SellerDescription OriginalSellerName,
    h.AmountPEN Amount, area.Category, l.UserId OriginalUserId,
    CASE WHEN area.Category='LICORES' AND ISNULL(channel.Code,'') NOT IN ('OFICINA','AUTOSERVICIOS') AND @original=0
        AND (p.HasAssignment=1 OR h.SourceDataset<>'AIRY_HIST_2026_VN_20261210' AND fixed.ColumnKey IS NULL)
        AND ISNULL(fixed.ColumnKey,'') NOT IN ('BRAND:OFICINA','BRAND:AUTOSERVICIOS') THEN selected.UserId END PortfolioUserId,
    CASE
        WHEN channel.Code='OFICINA' OR area.Category='OFICINA' OR fixed.ColumnKey='BRAND:OFICINA' THEN 'BRAND:OFICINA'
        WHEN area.Category IN ('ALIMENTOS','LIMPIEZA') THEN CONCAT('BRAND:',area.Category)
        WHEN channel.Code='AUTOSERVICIOS' THEN 'BRAND:AUTOSERVICIOS'
        WHEN transfer.Eligible=1 AND p.HasAssignment=1
            THEN CASE WHEN p.SellerUserId IS NULL THEN 'UNASSIGNED' ELSE CONCAT('USER:',p.SellerUserId) END
        WHEN fixed.ColumnKey IS NOT NULL THEN fixed.ColumnKey
        WHEN area.Category='OTROS' OR channel.Code='OTROS' THEN 'BRAND:OTROS'
        WHEN area.Category<>'LICORES' THEN 'UNCLASSIFIED'
        WHEN @original=0 AND h.SourceDataset<>'AIRY_HIST_2026_VN_20261210' AND selected.UserId IS NOT NULL THEN CONCAT('USER:',selected.UserId)
        WHEN @original=0 AND g.SellerUserId IS NOT NULL THEN CONCAT('USER:',g.SellerUserId)
        WHEN l.UserId IS NOT NULL AND (@original=1 OR ISNULL(gc.IsExplicit,0)=0) THEN CONCAT('USER:',l.UserId)
        ELSE 'UNASSIGNED'
    END ColumnKey,
    p.ClientId PortfolioClientId, transfer.Eligible PortfolioTransferEligible
FROM dbo.vw_CommercialEffectiveHistorical h
LEFT JOIN links l ON l.SellerCode=h.SellerCode
LEFT JOIN dbo.CommercialHistoricalBatchAttribution ba ON ba.SourceDataset=h.SourceDataset AND ba.SourceRow=h.SourceRow
LEFT JOIN portfolio p ON p.ClientCode=h.ClientCode
LEFT JOIN dbo.SalesTrackingGroupCodes gc ON gc.SellerCode=h.SellerCode
LEFT JOIN dbo.SalesTrackingGroups g ON g.Id=gc.GroupId AND g.Active=1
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
CROSS APPLY (VALUES (CASE
    WHEN area.Category='LICORES' AND UPPER(TRIM(g.Name)) IN ('RETAIL','AUTOSERVICIOS') THEN 'AUTOSERVICIOS'
    WHEN UPPER(TRIM(g.Name)) IN ('OFICINA','OTROS') THEN UPPER(TRIM(g.Name))
END)) channel(Code)
-- A saved code override takes precedence in the live view; original attribution retains the batch decisions.
CROSS APPLY (VALUES(CASE WHEN (ISNULL(gc.IsExplicit,0)=0 OR @original=1)
    AND (ba.ApplyFixedInOriginal=1 OR @original=0) THEN ba.FixedColumnKey END)) fixed(ColumnKey)
CROSS APPLY (VALUES(CASE WHEN p.HasAssignment=1 THEN p.SellerUserId
    ELSE COALESCE(ba.PortfolioUserId,p.SellerUserId) END)) selected(UserId)
CROSS APPLY (VALUES(CONVERT(bit,CASE WHEN @original=0 AND area.Category='LICORES'
    AND ISNULL(channel.Code,'') NOT IN ('OFICINA','AUTOSERVICIOS')
    AND ISNULL(fixed.ColumnKey,'') NOT IN ('BRAND:OFICINA','BRAND:AUTOSERVICIOS')
    THEN 1 ELSE 0 END))) transfer(Eligible)
WHERE h.SaleAtLocal>=@from AND h.SaleAtLocal<@until;
GO

CREATE OR ALTER FUNCTION dbo.fn_CommercialMovements(@from date,@until date,@asOf date,@original bit)
RETURNS TABLE AS RETURN
WITH links AS (
    SELECT SellerCode,MIN(UserId) UserId FROM dbo.UserSellerCodes
    GROUP BY SellerCode HAVING COUNT(DISTINCT UserId)=1
), delivered AS (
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
    ProductCode,ProductDescription,OriginalSellerCode,OriginalSellerName,Amount,Category,OriginalUserId,PortfolioUserId,ColumnKey
FROM dbo.fn_CommercialHistorical(@from,@until,@asOf,@original,N'[]')
UNION ALL
SELECT 'PEDIDOS',CONVERT(bigint,i.Id),d.SaleAtLocal,d.Number,c.Code,c.Name,i.ProductCode,p.Description,
    d.SellerCode,s.Name,CAST(i.Quantity*i.UnitPrice AS decimal(19,2)),category.Code,l.UserId,
    CASE WHEN category.Code='LICORES' AND channel.Code IS NULL AND @original=0 THEN a.SellerUserId END,
    CASE
      WHEN channel.Code='OFICINA' OR category.Code='OFICINA' THEN 'BRAND:OFICINA'
      WHEN category.Code IN ('ALIMENTOS','LIMPIEZA') THEN CONCAT('BRAND:',category.Code)
      WHEN channel.Code='AUTOSERVICIOS' THEN 'BRAND:AUTOSERVICIOS'
      WHEN category.Code='OTROS' OR channel.Code='OTROS' THEN 'BRAND:OTROS'
      WHEN category.Code='LICORES' AND @original=0 AND a.SellerUserId IS NOT NULL THEN CONCAT('USER:',a.SellerUserId)
      WHEN @original=0 AND g.SellerUserId IS NOT NULL THEN CONCAT('USER:',g.SellerUserId)
      WHEN l.UserId IS NOT NULL AND (@original=1 OR ISNULL(gc.IsExplicit,0)=0) THEN CONCAT('USER:',l.UserId)
      ELSE 'UNASSIGNED'
    END
FROM activeOrders d JOIN dbo.Clients c ON c.Id=d.ClientId JOIN dbo.OrderItems i ON i.OrderId=d.Id
JOIN dbo.Products p ON p.Code=i.ProductCode LEFT JOIN links l ON l.SellerCode=d.SellerCode
LEFT JOIN dbo.Sellers s ON s.Code=d.SellerCode
LEFT JOIN dbo.fn_CommercialPortfolio(@asOf) a ON a.ClientId=d.ClientId
LEFT JOIN dbo.SalesTrackingGroupCodes gc ON gc.SellerCode=d.SellerCode
LEFT JOIN dbo.SalesTrackingGroups g ON g.Id=gc.GroupId AND g.Active=1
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
CROSS APPLY (VALUES (CASE
    WHEN category.Code='LICORES' AND UPPER(TRIM(g.Name)) IN ('RETAIL','AUTOSERVICIOS') THEN 'AUTOSERVICIOS'
    WHEN UPPER(TRIM(g.Name)) IN ('OFICINA','OTROS') THEN UPPER(TRIM(g.Name))
END)) channel(Code);
GO
COMMIT TRANSACTION;
