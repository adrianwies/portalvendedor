-- Companion for the supplied SQL. Run inside its transaction after loading #NewSales.
-- Contains attribution only, with no writes to the source columns, customer portfolios or closings.
IF DB_NAME()<>N'APLICACION_CONTA_DESARROLLO' OR @@TRANCOUNT<>1 OR OBJECT_ID('tempdb..#NewSales') IS NULL
    THROW 51100,'Required: scoped development replacement transaction.',1;
IF OBJECT_ID('dbo.CommercialHistoricalBatchAttribution','U') IS NOT NULL
    THROW 51101,'Batch attribution already exists. Review before rerunning.',1;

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

-- Multiple reference rows for a client are allowed only if the applicable destination is unequivocal.
WITH reference AS (
    SELECT CONVERT(varchar(30),CodigoCliente) COLLATE DATABASE_DEFAULT ClientCode,
           MIN(UPPER(TRIM(GrupoResumen))) ReportGroup
    FROM #ReferenciaCarteraNoviembre2025
    WHERE LEN(CodigoCliente) BETWEEN 1 AND 30
    GROUP BY CONVERT(varchar(30),CodigoCliente) COLLATE DATABASE_DEFAULT
    HAVING COUNT(DISTINCT UPPER(TRIM(GrupoResumen)))=1
), profiles AS (
    SELECT UPPER(TRIM(UserName)) Profile,MIN(Id) Id
    FROM dbo.Users WHERE Role='Seller'
    GROUP BY UPPER(TRIM(UserName))
    HAVING COUNT(*)=1
)
INSERT dbo.CommercialHistoricalBatchAttribution(SourceDataset,SourceRow,FixedColumnKey,PortfolioUserId,ApplyFixedInOriginal)
SELECT s.SourceDataset,s.SourceRow,
    CASE
        WHEN s.GlobalSeller='OFICINA' THEN 'BRAND:OFICINA'
        WHEN s.SourceYear=2026 AND s.CategoryGroup='LICORES' AND s.GlobalSeller IN ('GERMAN','JORGE','PATRICIA FERNANDEZ') THEN 'BRAND:OTROS'
        WHEN s.SourceYear=2025 AND s.CategoryGroup='LICORES' AND r.ReportGroup='OTROS' THEN 'BRAND:OTROS'
    END,
    CASE WHEN s.SourceYear=2025 AND s.CategoryGroup='LICORES'
           AND s.GlobalSeller NOT IN ('OFICINA','AUTOSERVICIOS') THEN p.Id END,
    CONVERT(bit,CASE WHEN s.GlobalSeller='OFICINA' OR s.SourceYear=2026 THEN 1 ELSE 0 END)
FROM #NewSales s
LEFT JOIN reference r ON r.ClientCode=s.ClientCode AND s.SourceYear=2025
LEFT JOIN profiles p ON p.Profile=r.ReportGroup COLLATE DATABASE_DEFAULT
WHERE s.GlobalSeller='OFICINA' OR
      (s.SourceYear=2026 AND s.CategoryGroup='LICORES' AND s.GlobalSeller IN ('GERMAN','JORGE','PATRICIA FERNANDEZ')) OR
      (s.SourceYear=2025 AND s.CategoryGroup='LICORES' AND s.GlobalSeller NOT IN ('OFICINA','AUTOSERVICIOS')
       AND (r.ReportGroup='OTROS' OR p.Id IS NOT NULL));

-- Keep the general engine intact and apply overrides only to the two imported datasets.
DECLARE @definition nvarchar(max)=OBJECT_DEFINITION(OBJECT_ID(N'dbo.fn_CommercialHistorical'));
IF CHARINDEX(N'LEFT JOIN links l ON l.SellerCode=h.SellerCode',@definition)=0
 OR CHARINDEX(N'WHEN area.Category IN (',@definition)=0
 OR CHARINDEX(N'WHEN @original=0 AND p.SellerUserId IS NOT NULL THEN CONCAT',@definition)=0
    THROW 51102,'Unexpected historical function definition. No changes committed.',1;
SET @definition=REPLACE(@definition,N'LEFT JOIN links l ON l.SellerCode=h.SellerCode',
    N'LEFT JOIN links l ON l.SellerCode=h.SellerCode
      LEFT JOIN dbo.CommercialHistoricalBatchAttribution ba ON ba.SourceDataset=h.SourceDataset AND ba.SourceRow=h.SourceRow');
SET @definition=REPLACE(@definition,N'WHEN area.Category IN (',
    N'WHEN ba.FixedColumnKey IS NOT NULL AND (ba.ApplyFixedInOriginal=1 OR @original=0) THEN ba.FixedColumnKey
        WHEN area.Category IN (');
SET @definition=REPLACE(@definition,N'WHEN @original=0 AND p.SellerUserId IS NOT NULL THEN CONCAT(''USER:'',p.SellerUserId)',
    N'WHEN @original=0 AND h.SourceDataset<>''AIRY_HIST_2026_VN_20261210'' AND selected.UserId IS NOT NULL THEN CONCAT(''USER:'',selected.UserId)');
SET @definition=REPLACE(@definition,N'AND @original=0 THEN p.SellerUserId END PortfolioUserId',
    N'AND @original=0 AND h.SourceDataset<>''AIRY_HIST_2026_VN_20261210'' AND ba.FixedColumnKey IS NULL THEN selected.UserId END PortfolioUserId');
SET @definition=REPLACE(@definition,N'WHERE h.SaleAtLocal>=@from',
    N'OUTER APPLY (
        SELECT TOP(1) 1 HasExplicitAssignment
        FROM dbo.Clients c JOIN dbo.CommercialPortfolioChanges d ON d.ClientId=c.Id
        JOIN dbo.CommercialPortfolioOperations o ON o.Id=d.OperationId
        WHERE ba.PortfolioUserId IS NOT NULL AND c.Code=h.ClientCode AND o.EffectiveDate<=@asOf
      ) explicitAssignment
      CROSS APPLY (VALUES(CASE WHEN explicitAssignment.HasExplicitAssignment IS NULL AND NOT EXISTS(
            SELECT 1 FROM OPENJSON(@changes) WITH(ClientId int ''$.clientId'') q JOIN dbo.Clients c ON c.Id=q.ClientId WHERE c.Code=h.ClientCode
        ) THEN COALESCE(ba.PortfolioUserId,p.SellerUserId) ELSE p.SellerUserId END)) selected(UserId)
      WHERE h.SaleAtLocal>=@from');
SET @definition=N'CREATE OR ALTER '+SUBSTRING(@definition,CHARINDEX(N'FUNCTION ',UPPER(@definition)),LEN(@definition));
EXEC sys.sp_executesql @definition;
