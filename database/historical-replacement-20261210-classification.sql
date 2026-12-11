-- Companion for the supplied SQL. Run inside its transaction after loading #NewSales.
-- Contains attribution only, with no writes to the source columns, customer portfolios or closings.
IF DB_NAME()<>N'APLICACION_CONTA_DESARROLLO' OR @@TRANCOUNT<>1 OR OBJECT_ID('tempdb..#NewSales') IS NULL
    THROW 51100,'Required: scoped development replacement transaction.',1;
IF OBJECT_ID('dbo.CommercialHistoricalBatchAttribution','U') IS NULL
    THROW 51101,'Apply commercial-sales-codes.sql before preparing batch attribution.',1;
IF EXISTS (SELECT 1 FROM dbo.CommercialHistoricalBatchAttribution a
           JOIN #NewSales s ON s.SourceDataset=a.SourceDataset AND s.SourceRow=a.SourceRow)
    THROW 51102,'Batch attribution already exists. Review before rerunning.',1;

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
