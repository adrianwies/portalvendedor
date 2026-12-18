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
        PreviousHasAssignment bit NOT NULL CONSTRAINT DF_Portfolio_PreviousHasAssignment DEFAULT(0),
        HasAssignment bit NOT NULL CONSTRAINT DF_Portfolio_HasAssignment DEFAULT(1),
        CONSTRAINT PK_PortfolioChanges PRIMARY KEY (OperationId, ClientId),
        CONSTRAINT CK_Portfolio_ActualChange CHECK (
            PreviousHasAssignment <> HasAssignment OR ISNULL(PreviousUserId,0) <> ISNULL(SellerUserId,0)
        )
    );
    CREATE INDEX IX_Portfolio_Client ON dbo.CommercialPortfolioChanges(ClientId, OperationId DESC)
        INCLUDE (PreviousUserId, SellerUserId);
END;
IF COL_LENGTH('dbo.CommercialPortfolioChanges','PreviousHasAssignment') IS NULL
BEGIN
    ALTER TABLE dbo.CommercialPortfolioChanges ADD PreviousHasAssignment bit NULL,HasAssignment bit NULL;
    EXEC sys.sp_executesql N'
        UPDATE currentChange SET
            PreviousHasAssignment=CASE WHEN prior.OperationId IS NULL THEN 0 ELSE 1 END,
            HasAssignment=1
        FROM dbo.CommercialPortfolioChanges currentChange
        JOIN dbo.CommercialPortfolioOperations currentOperation ON currentOperation.Id=currentChange.OperationId
        OUTER APPLY (
            SELECT TOP (1) previousChange.OperationId
            FROM dbo.CommercialPortfolioChanges previousChange
            JOIN dbo.CommercialPortfolioOperations previousOperation ON previousOperation.Id=previousChange.OperationId
            WHERE previousChange.ClientId=currentChange.ClientId
              AND (previousOperation.EffectiveDate<currentOperation.EffectiveDate OR
                  (previousOperation.EffectiveDate=currentOperation.EffectiveDate AND previousOperation.Id<currentOperation.Id))
            ORDER BY previousOperation.EffectiveDate DESC,previousOperation.Id DESC
        ) prior;';
    EXEC sys.sp_executesql N'ALTER TABLE dbo.CommercialPortfolioChanges ALTER COLUMN PreviousHasAssignment bit NOT NULL;
        ALTER TABLE dbo.CommercialPortfolioChanges ALTER COLUMN HasAssignment bit NOT NULL;
        ALTER TABLE dbo.CommercialPortfolioChanges ADD CONSTRAINT DF_Portfolio_PreviousHasAssignment DEFAULT(0) FOR PreviousHasAssignment;
        ALTER TABLE dbo.CommercialPortfolioChanges ADD CONSTRAINT DF_Portfolio_HasAssignment DEFAULT(1) FOR HasAssignment;';
END;
GO
IF EXISTS(SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('dbo.CommercialPortfolioChanges') AND name='CK_Portfolio_ActualChange')
    ALTER TABLE dbo.CommercialPortfolioChanges DROP CONSTRAINT CK_Portfolio_ActualChange;
ALTER TABLE dbo.CommercialPortfolioChanges WITH CHECK ADD CONSTRAINT CK_Portfolio_ActualChange CHECK (
    PreviousHasAssignment <> HasAssignment OR ISNULL(PreviousUserId,0) <> ISNULL(SellerUserId,0)
);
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
WITH effective AS (
    SELECT d.ClientId,d.OperationId,d.SellerUserId,d.HasAssignment,
        ROW_NUMBER() OVER(PARTITION BY d.ClientId ORDER BY o.EffectiveDate DESC,o.Id DESC) Position
    FROM dbo.CommercialPortfolioChanges d
    JOIN dbo.CommercialPortfolioOperations o ON o.Id=d.OperationId
    WHERE o.EffectiveDate<=@asOf
), baseline AS (
    SELECT a.ClientCode,MIN(a.AssignedUserId) UserId
    FROM dbo.HistoricalClientSellerAssignments a
    WHERE a.SourceYear=2025 AND a.MatchStatus='MATCHED'
        AND a.AssignedUserId IS NOT NULL AND a.UpdatedAt<DATEADD(day,1,CONVERT(datetime2,@asOf))
    GROUP BY a.ClientCode HAVING COUNT(*)=1
)
SELECT c.Id ClientId,c.Code ClientCode,c.Name ClientName,
    CASE WHEN latest.OperationId IS NOT NULL AND latest.HasAssignment=1 THEN latest.SellerUserId ELSE baseline.UserId END SellerUserId,
    CASE WHEN latest.HasAssignment=1 THEN latest.OperationId END AssignmentOperationId
FROM dbo.Clients c
LEFT JOIN effective latest ON latest.ClientId=c.Id AND latest.Position=1
LEFT JOIN baseline ON baseline.ClientCode=c.Code;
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
          (EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio(@today) p WHERE p.SellerUserId=i.Id)
           AND NOT(i.Active=0 AND i.Role='Seller'
              AND ISNULL(TRY_CONVERT(int,SESSION_CONTEXT(N'Airy.PortfolioKeepPendingUser')),0)=i.Id))
          OR EXISTS(SELECT 1 FROM dbo.CommercialPortfolioChanges x
                    JOIN dbo.CommercialPortfolioOperations o ON o.Id=x.OperationId
                    WHERE x.SellerUserId=i.Id AND o.EffectiveDate>@today)
        )
    )
        THROW 50140,N'Redistribuye la cartera vigente y las asignaciones programadas antes de desactivar al vendedor.',1;
END;
GO
