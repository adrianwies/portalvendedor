-- Read-only regression against the validated local historical lots.
SET NOCOUNT ON;
DECLARE @portfolio date=CONVERT(date,DATEADD(hour,-5,SYSUTCDATETIME()));

SELECT SourceDataset,SourceRow,SaleAtLocal,Amount,Category,ColumnKey,OriginalSellerCode
INTO #Movements
FROM dbo.fn_CommercialMovements('20250101','20270101',@portfolio,0);

IF EXISTS (
    SELECT SourceDataset,SourceRow FROM #Movements
    GROUP BY SourceDataset,SourceRow HAVING COUNT_BIG(*)<>1
) THROW 51310,'A movement was returned more than once.',1;

IF EXISTS (
    SELECT SourceDataset,CONVERT(bigint,SourceRow),AmountPEN
    FROM dbo.vw_CommercialEffectiveHistorical
    WHERE SaleAtLocal>='20250101' AND SaleAtLocal<'20270101'
    EXCEPT SELECT SourceDataset,SourceRow,Amount FROM #Movements
) THROW 51311,'An effective historical movement is missing or its amount changed.',1;

IF EXISTS (
    SELECT 1 FROM #Movements m
    WHERE m.ColumnKey='BRAND:AUTOSERVICIOS' AND (m.Category<>'LICORES' OR NOT EXISTS(
        SELECT 1 FROM dbo.SalesTrackingGroupCodes gc
        JOIN dbo.SalesTrackingGroups g ON g.Id=gc.GroupId AND g.Active=1
        WHERE gc.SellerCode=m.OriginalSellerCode AND UPPER(TRIM(g.Name)) IN ('RETAIL','AUTOSERVICIOS')
    ))
) THROW 51312,'Retail includes a movement outside its rule.',1;

IF EXISTS (
    SELECT 1 FROM (VALUES
        (2025,0,6289,5529235.30),(2026,0,29071,19718962.45),
        (2025,11,2947,2771140.50),(2026,11,2985,2459697.42)
    ) expected(SaleYear,SaleMonth,ExpectedCount,ExpectedAmount)
    CROSS APPLY (
        SELECT COUNT_BIG(*) LineCount,SUM(Amount) Total
        FROM #Movements
        WHERE YEAR(SaleAtLocal)=expected.SaleYear
          AND (expected.SaleMonth=0 OR MONTH(SaleAtLocal)=expected.SaleMonth)
    ) actual
    WHERE actual.LineCount<>expected.ExpectedCount OR actual.Total<>expected.ExpectedAmount
) THROW 51313,'A validated period no longer matches its count and net total.',1;

PRINT 'OK: Retail, unique historical movements and annual/November controls.';
