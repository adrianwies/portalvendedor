SET NOCOUNT ON;

SELECT COUNT_BIG(*) AS OriginalLines, SUM(AmountPEN) AS OriginalTotal
FROM dbo.HistoricalSalesLines WHERE SourceYear=2025;

SELECT COUNT_BIG(*) AS ResolvedLines, SUM(AmountPEN) AS ResolvedTotal
FROM dbo.vw_HistoricalSalesResolved WHERE SourceYear=2025;

SELECT COUNT(*) AS Clients,
 SUM(CASE WHEN MatchStatus='MATCHED' THEN 1 ELSE 0 END) AS Matched,
 SUM(CASE WHEN MatchStatus='UNMATCHED' THEN 1 ELSE 0 END) AS Pending,
 SUM(CASE WHEN MatchStatus='AMBIGUOUS' THEN 1 ELSE 0 END) AS Ambiguous
FROM dbo.HistoricalClientSellerAssignments WHERE SourceYear=2025;

SELECT SUM(AmountPEN) AS AlejandraTo20251126
FROM dbo.vw_HistoricalSalesResolved
WHERE SourceYear=2025 AND ReportArea='LICORES'
 AND SaleAtLocal>='20251101' AND SaleAtLocal<'20251127'
 AND UPPER(UpdatedSellerName)='ALEJANDRA';

SELECT SUM(AmountPEN) AS AlejandraNovember2025
FROM dbo.vw_HistoricalSalesResolved
WHERE SourceYear=2025 AND ReportArea='LICORES'
 AND SaleAtLocal>='20251101' AND SaleAtLocal<'20251201'
 AND UPPER(UpdatedSellerName)='ALEJANDRA';

SELECT
 SUM(CASE WHEN AssignedUserId=3003 THEN AmountPEN ELSE 0 END) AS EffectiveUserTotal,
 SUM(CASE WHEN UPPER(UpdatedSellerName)='ALEJANDRA' THEN AmountPEN ELSE 0 END) AS ExplicitDistributionTotal,
 SUM(CASE WHEN AssignedUserId=3003 AND ClientAttributionStatus<>'MATCHED' THEN AmountPEN ELSE 0 END) AS PendingKeptWithOriginal
FROM dbo.vw_HistoricalSalesResolved
WHERE SourceYear=2025 AND ReportArea='LICORES'
 AND SaleAtLocal>='20251101' AND SaleAtLocal<'20251127';

SELECT ReportArea, SUM(AmountPEN) AS AlejandraAmount
FROM dbo.vw_HistoricalSalesResolved
WHERE SourceYear=2025 AND AssignedUserId=3003
 AND SaleAtLocal>='20251101' AND SaleAtLocal<'20251127'
GROUP BY ReportArea ORDER BY ReportArea;

SELECT SourceYear,ClientAttributionStatus,COUNT_BIG(*) AS Lines,SUM(AmountPEN) AS AmountPEN
FROM dbo.vw_HistoricalSalesResolved
WHERE SourceYear IN(2025,2026)
GROUP BY SourceYear,ClientAttributionStatus
ORDER BY SourceYear,ClientAttributionStatus;

WITH delivered AS (
 SELECT o.Id,o.SellerCode,MIN(e.CreatedAt) DeliveredAt
 FROM dbo.Orders o JOIN dbo.OrderFulfillmentEvents e ON e.OrderId=o.Id AND e.Status='Delivered'
 WHERE o.Status='Accepted' GROUP BY o.Id,o.SellerCode
)
SELECT SUM(CAST(i.Quantity*i.UnitPrice AS decimal(19,2))) AS OperationalAmountStillEligible
FROM delivered d JOIN dbo.OrderItems i ON i.OrderId=d.Id
WHERE CAST(DATEADD(hour,-5,d.DeliveredAt) AS date)>='20251101'
 AND CAST(DATEADD(hour,-5,d.DeliveredAt) AS date)<'20251127'
 AND NOT EXISTS(SELECT 1 FROM dbo.HistoricalSalesLines hm WHERE hm.SourceYear=YEAR(DATEADD(hour,-5,d.DeliveredAt)) AND MONTH(hm.SaleAtLocal)=MONTH(DATEADD(hour,-5,d.DeliveredAt)));

SELECT SUM(AmountPEN) AS Historical2026To26
FROM dbo.vw_HistoricalSalesResolved
WHERE SourceYear=2026 AND SaleAtLocal>='20261101' AND SaleAtLocal<'20261127';
