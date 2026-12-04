SET NOCOUNT ON;

SELECT SourceYear,ReportArea,COUNT_BIG(*) AS Lines,SUM(AmountPEN) AS AmountPEN
FROM dbo.vw_HistoricalSalesResolved
WHERE SaleAtLocal>='20251101' AND SaleAtLocal<'20251127' AND SourceYear=2025
GROUP BY SourceYear,ReportArea ORDER BY ReportArea;

SELECT SourceYear,ReportArea,COUNT_BIG(*) AS Lines,SUM(AmountPEN) AS AmountPEN
FROM dbo.vw_HistoricalSalesResolved
WHERE SaleAtLocal>='20261101' AND SaleAtLocal<'20261127' AND SourceYear=2026
GROUP BY SourceYear,ReportArea ORDER BY ReportArea;

SELECT SourceYear,SUM(AmountPEN) AS TrackingTotal
FROM dbo.vw_HistoricalSalesResolved
WHERE ((SourceYear=2025 AND SaleAtLocal>='20251101' AND SaleAtLocal<'20251127')
    OR (SourceYear=2026 AND SaleAtLocal>='20261101' AND SaleAtLocal<'20261127'))
 AND ReportArea IN('LICORES','ALIMENTOS','LIMPIEZA')
GROUP BY SourceYear ORDER BY SourceYear;
