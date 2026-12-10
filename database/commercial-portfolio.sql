SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
BEGIN TRANSACTION;

IF OBJECT_ID('dbo.CommercialPortfolioOperations','U') IS NULL
BEGIN
    CREATE TABLE dbo.CommercialPortfolioOperations (
        Id bigint IDENTITY PRIMARY KEY,
        EffectiveDate date NOT NULL,
        Reason nvarchar(500) NOT NULL,
        ActorUserId int NOT NULL REFERENCES dbo.Users(Id),
        RecordedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
        ReversesId bigint NULL REFERENCES dbo.CommercialPortfolioOperations(Id)
    );
    CREATE UNIQUE INDEX UX_Portfolio_Reversal ON dbo.CommercialPortfolioOperations(ReversesId)
        WHERE ReversesId IS NOT NULL;

    CREATE TABLE dbo.CommercialPortfolioChanges (
        OperationId bigint NOT NULL REFERENCES dbo.CommercialPortfolioOperations(Id),
        ClientId int NOT NULL REFERENCES dbo.Clients(Id),
        PreviousUserId int NULL REFERENCES dbo.Users(Id),
        SellerUserId int NULL REFERENCES dbo.Users(Id),
        CONSTRAINT PK_PortfolioChanges PRIMARY KEY (OperationId, ClientId),
        CONSTRAINT CK_Portfolio_ActualChange CHECK (
            ISNULL(PreviousUserId,0) <> ISNULL(SellerUserId,0)
        )
    );
    CREATE INDEX IX_Portfolio_Client ON dbo.CommercialPortfolioChanges(ClientId, OperationId DESC)
        INCLUDE (PreviousUserId, SellerUserId);
END;
IF OBJECT_ID('dbo.CommercialTrackingClosures','U') IS NULL
BEGIN
    CREATE TABLE dbo.CommercialTrackingClosures (
        Id bigint IDENTITY PRIMARY KEY,
        PeriodId int NOT NULL REFERENCES dbo.SalesTrackingPeriods(Id),
        Version int NOT NULL,
        Cutoff date NOT NULL,
        ComparisonYear smallint NOT NULL,
        PortfolioDate date NOT NULL,
        RuleVersion int NOT NULL,
        ActorUserId int NOT NULL REFERENCES dbo.Users(Id),
        ClosedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
        ReportJson nvarchar(max) NOT NULL CHECK(ISJSON(ReportJson)=1),
        PortfolioJson nvarchar(max) NOT NULL CHECK(ISJSON(PortfolioJson)=1),
        CONSTRAINT UX_CommercialClosure_Version UNIQUE (PeriodId,Version)
    );
END;
IF OBJECT_ID('dbo.CommercialHistoricalImports','U') IS NULL
BEGIN
    CREATE TABLE dbo.CommercialHistoricalImports (
        Id uniqueidentifier PRIMARY KEY,
        FileName nvarchar(255) NOT NULL,
        FileHash char(64) NOT NULL,
        ActorUserId int NOT NULL REFERENCES dbo.Users(Id),
        CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
        AppliedAt datetime2 NULL,
        CorrectionReason nvarchar(500) NULL,
        AppliedCount int NULL
    );
    CREATE INDEX IX_CommercialHistoricalImports_Hash ON dbo.CommercialHistoricalImports(FileHash,AppliedAt);
    CREATE TABLE dbo.CommercialHistoricalImportRows (
        BatchId uniqueidentifier NOT NULL REFERENCES dbo.CommercialHistoricalImports(Id),
        Line int NOT NULL,
        MovementKey nvarchar(140) COLLATE Latin1_General_100_BIN2 NULL,
        PayloadHash char(64) NULL,
        DataJson nvarchar(max) NOT NULL CHECK(ISJSON(DataJson)=1),
        Observation nvarchar(300) NULL,
        Amount decimal(19,2) NULL,
        SaleDate date NULL,
        CONSTRAINT PK_CommercialHistoricalImportRows PRIMARY KEY(BatchId,Line)
    );
    CREATE TABLE dbo.CommercialHistoricalMovementVersions (
        SourceDataset varchar(80) NOT NULL,
        SourceRow int NOT NULL,
        MovementKey nvarchar(140) COLLATE Latin1_General_100_BIN2 NOT NULL,
        PayloadHash char(64) NOT NULL,
        BatchId uniqueidentifier NOT NULL,
        Active bit NOT NULL,
        CONSTRAINT PK_CommercialHistoricalMovementVersions PRIMARY KEY(SourceDataset,SourceRow),
        CONSTRAINT FK_CommercialHistoricalMovementVersions_Import FOREIGN KEY(BatchId,SourceRow)
            REFERENCES dbo.CommercialHistoricalImportRows(BatchId,Line)
    );
    CREATE UNIQUE INDEX UX_CommercialHistoricalMovement_Active ON dbo.CommercialHistoricalMovementVersions(MovementKey) WHERE Active=1;
END;
IF OBJECT_ID('dbo.CommercialClassificationRules','U') IS NULL
BEGIN
    CREATE TABLE dbo.CommercialClassificationRules (
        Id int IDENTITY PRIMARY KEY,
        SourceCategory nvarchar(100) NOT NULL,
        SellerCode varchar(30) NOT NULL,
        TargetCategory varchar(20) NULL CHECK(TargetCategory IN ('LICORES','ALIMENTOS','LIMPIEZA','AUTOSERVICIOS','OFICINA','OTROS')),
        Reason nvarchar(500) NOT NULL,
        ActorUserId int NOT NULL REFERENCES dbo.Users(Id),
        RecordedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_CommercialRules_Key ON dbo.CommercialClassificationRules(SourceCategory,SellerCode,Id DESC) INCLUDE(TargetCategory);
END;
IF COL_LENGTH('dbo.CommercialHistoricalImportRows','AppliedState') IS NULL
    ALTER TABLE dbo.CommercialHistoricalImportRows ADD AppliedState nvarchar(20) NULL;
IF OBJECT_ID('dbo.CommercialLegacyHistoricalLinks','U') IS NULL
BEGIN
    CREATE TABLE dbo.CommercialLegacyHistoricalLinks(
        SourceDataset varchar(80) NOT NULL,
        SourceRow int NOT NULL,
        MovementKey nvarchar(140) COLLATE Latin1_General_100_BIN2 NOT NULL UNIQUE,
        BatchId uniqueidentifier NOT NULL REFERENCES dbo.CommercialHistoricalImports(Id),
        ActorUserId int NOT NULL REFERENCES dbo.Users(Id),
        RecordedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_CommercialLegacyHistoricalLinks PRIMARY KEY(SourceDataset,SourceRow)
    );
END;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.HistoricalSalesLines') AND name='IX_CommercialHistorical_Date')
    CREATE INDEX IX_CommercialHistorical_Date ON dbo.HistoricalSalesLines(SaleAtLocal)
        INCLUDE(SourceDataset,SourceRow,ClientCode,SellerCode,CategoryGroup,AmountPEN);
COMMIT;
GO

CREATE OR ALTER VIEW dbo.vw_CommercialEffectiveHistorical AS
SELECT h.* FROM dbo.HistoricalSalesLines h
LEFT JOIN dbo.CommercialHistoricalMovementVersions v ON v.SourceDataset=h.SourceDataset AND v.SourceRow=h.SourceRow
WHERE v.Active=1 OR (v.SourceDataset IS NULL AND NOT EXISTS (
    SELECT 1 FROM dbo.CommercialLegacyHistoricalLinks legacy
    JOIN dbo.CommercialHistoricalMovementVersions replacement ON replacement.MovementKey=legacy.MovementKey AND replacement.Active=1
    WHERE legacy.SourceDataset=h.SourceDataset AND legacy.SourceRow=h.SourceRow
));
GO

-- Keep the existing historical document contract while suppressing superseded revisions.
DECLARE @resolved nvarchar(max)=OBJECT_DEFINITION(OBJECT_ID(N'dbo.vw_HistoricalSalesResolved'));
IF CHARINDEX(N'FROM dbo.HistoricalSalesLines h',@resolved)>0
BEGIN
    SET @resolved=REPLACE(@resolved,N'FROM dbo.HistoricalSalesLines h',N'FROM dbo.vw_CommercialEffectiveHistorical h');
    SET @resolved=SUBSTRING(@resolved,CHARINDEX(N'VIEW ',UPPER(@resolved)),LEN(@resolved));
    SET @resolved=N'CREATE OR ALTER '+@resolved;
    EXEC sys.sp_executesql @resolved;
END;
GO

CREATE OR ALTER FUNCTION dbo.fn_CommercialPortfolio(@asOf date)
RETURNS TABLE AS RETURN
SELECT c.Id ClientId,c.Code ClientCode,c.Name ClientName,
    CASE WHEN latest.OperationId IS NOT NULL THEN latest.SellerUserId ELSE baseline.UserId END SellerUserId
FROM dbo.Clients c
OUTER APPLY (
    SELECT TOP (1) d.OperationId,d.SellerUserId
    FROM dbo.CommercialPortfolioChanges d
    JOIN dbo.CommercialPortfolioOperations o ON o.Id=d.OperationId
    WHERE d.ClientId=c.Id AND o.EffectiveDate<=@asOf
    ORDER BY o.EffectiveDate DESC,o.Id DESC
) latest
OUTER APPLY (
    SELECT CASE WHEN COUNT(*)=1 THEN MIN(a.AssignedUserId) END UserId
    FROM dbo.HistoricalClientSellerAssignments a
    WHERE a.SourceYear=2025 AND a.ClientCode=c.Code AND a.MatchStatus='MATCHED'
        AND a.AssignedUserId IS NOT NULL AND CONVERT(date,a.UpdatedAt)<=@asOf
) baseline;
GO

CREATE OR ALTER TRIGGER dbo.tr_CommercialPortfolio_ProtectSeller
ON dbo.Users AFTER UPDATE AS
BEGIN
    SET NOCOUNT ON;
    IF NOT (UPDATE(Active) OR UPDATE(Role)) RETURN;
    DECLARE @today date=CONVERT(date,DATEADD(hour,-5,SYSUTCDATETIME()));
    IF EXISTS (
        SELECT 1 FROM deleted d JOIN inserted i ON i.Id=d.Id
        WHERE d.Role='Seller' AND d.Active=1 AND (i.Active=0 OR i.Role<>'Seller')
        AND (
          EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio(@today) p WHERE p.SellerUserId=i.Id)
          OR EXISTS(SELECT 1 FROM dbo.CommercialPortfolioChanges x
                    JOIN dbo.CommercialPortfolioOperations o ON o.Id=x.OperationId
                    WHERE x.SellerUserId=i.Id AND o.EffectiveDate>@today)
        )
    )
        THROW 50140,N'Redistribuye la cartera vigente y las asignaciones programadas antes de desactivar al vendedor.',1;
END;
GO

CREATE OR ALTER FUNCTION dbo.fn_CommercialHistorical(@from date,@until date,@asOf date,@original bit,@changes nvarchar(max))
RETURNS TABLE AS RETURN
WITH links AS (
    SELECT SellerCode,MIN(UserId) UserId FROM dbo.UserSellerCodes
    GROUP BY SellerCode HAVING COUNT(DISTINCT UserId)=1
), portfolio AS (
    SELECT p.ClientCode,CASE WHEN a.ClientId IS NULL THEN p.SellerUserId ELSE a.SellerUserId END SellerUserId
    FROM dbo.fn_CommercialPortfolio(@asOf) p
    LEFT JOIN OPENJSON(@changes) WITH(ClientId int '$.clientId',SellerUserId int '$.sellerUserId') a ON a.ClientId=p.ClientId
)
SELECT h.SourceDataset,h.SourceRow,h.SaleAtLocal,h.InvoiceNumber,h.ClientCode,h.ClientName,
    h.ProductCode,h.ProductDescription,h.SellerCode OriginalSellerCode,h.SellerDescription OriginalSellerName,
    h.AmountPEN Amount, area.Category, l.UserId OriginalUserId,
    CASE WHEN area.Category='LICORES' AND channel.Code IS NULL AND @original=0 THEN p.SellerUserId END PortfolioUserId,
    CASE
        WHEN area.Category IN ('ALIMENTOS','LIMPIEZA','AUTOSERVICIOS','OFICINA','OTROS') THEN CONCAT('BRAND:',area.Category)
        WHEN channel.Code IS NOT NULL THEN CONCAT('BRAND:',channel.Code)
        WHEN area.Category<>'LICORES' THEN 'UNCLASSIFIED'
        WHEN @original=0 AND p.SellerUserId IS NOT NULL THEN CONCAT('USER:',p.SellerUserId)
        WHEN l.UserId IS NOT NULL THEN CONCAT('USER:',l.UserId)
        ELSE 'UNASSIGNED'
    END ColumnKey
FROM dbo.vw_CommercialEffectiveHistorical h
LEFT JOIN links l ON l.SellerCode=h.SellerCode
LEFT JOIN portfolio p ON p.ClientCode=h.ClientCode
LEFT JOIN dbo.SalesTrackingGroupCodes gc ON gc.SellerCode=h.SellerCode
LEFT JOIN dbo.SalesTrackingGroups g ON g.Id=gc.GroupId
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
    WHEN UPPER(TRIM(g.Name)) IN ('RETAIL','AUTOSERVICIOS') THEN 'AUTOSERVICIOS'
    WHEN UPPER(TRIM(g.Name)) IN ('OFICINA','OTROS') THEN UPPER(TRIM(g.Name))
END)) channel(Code)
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
      WHEN category.Code IN ('ALIMENTOS','LIMPIEZA','AUTOSERVICIOS','OFICINA','OTROS') THEN CONCAT('BRAND:',category.Code)
      WHEN channel.Code IS NOT NULL THEN CONCAT('BRAND:',channel.Code)
      WHEN category.Code='LICORES' AND @original=0 AND a.SellerUserId IS NOT NULL THEN CONCAT('USER:',a.SellerUserId)
      WHEN l.UserId IS NOT NULL THEN CONCAT('USER:',l.UserId)
      ELSE 'UNASSIGNED'
    END
FROM activeOrders d JOIN dbo.Clients c ON c.Id=d.ClientId JOIN dbo.OrderItems i ON i.OrderId=d.Id
JOIN dbo.Products p ON p.Code=i.ProductCode LEFT JOIN links l ON l.SellerCode=d.SellerCode
LEFT JOIN dbo.Sellers s ON s.Code=d.SellerCode
LEFT JOIN dbo.fn_CommercialPortfolio(@asOf) a ON a.ClientId=d.ClientId
LEFT JOIN dbo.SalesTrackingGroupCodes gc ON gc.SellerCode=d.SellerCode
LEFT JOIN dbo.SalesTrackingGroups g ON g.Id=gc.GroupId
CROSS APPLY (VALUES (UPPER(TRIM(COALESCE(NULLIF(p.Brand,''),p.Family,''))))) raw(Code)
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
    WHEN UPPER(TRIM(g.Name)) IN ('RETAIL','AUTOSERVICIOS') THEN 'AUTOSERVICIOS'
    WHEN UPPER(TRIM(g.Name)) IN ('OFICINA','OTROS') THEN UPPER(TRIM(g.Name))
END)) channel(Code);
GO
