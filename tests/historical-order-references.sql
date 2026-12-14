-- Read-only checks for the reconciled local lots.
SET NOCOUNT ON;
IF (SELECT COUNT_BIG(*) FROM dbo.HistoricalOrderReferences)<>10641
 OR (SELECT COUNT_BIG(*) FROM dbo.HistoricalOrderReferenceLines)<>35360
    THROW 52110,'Conteo de referencias o lineas inesperado.',1;
IF (SELECT COUNT_BIG(*) FROM dbo.HistoricalOrderReferences WHERE IsAdjustment=1)<>436
    THROW 52111,'Conteo de ajustes inesperado.',1;
IF EXISTS(
    SELECT 1 FROM dbo.HistoricalOrderReferences r JOIN dbo.Orders o ON o.Number=r.Number OR
      (o.SellerCode=r.SellerCode AND o.SequenceYear=r.ReferenceYear AND o.SequenceMonth=r.ReferenceMonth AND o.SequenceNo=r.SequenceNo)
)
    THROW 52112,'Colision con orden operativa.',1;
IF NOT EXISTS(
    SELECT 1 FROM dbo.HistoricalOrderReferences r
    JOIN dbo.HistoricalOrderReferenceLines l ON l.ReferenceId=r.Id
    JOIN dbo.HistoricalSalesLines h ON h.SourceDataset=l.SourceDataset AND h.SourceRow=l.SourceRow
    WHERE r.SellerCode='E01' AND r.Document='CFN01002062' AND r.IsAdjustment=1 AND r.ReferenceDate='20251104'
    GROUP BY r.Id HAVING COUNT(DISTINCT h.SourceMonth)=2 AND SUM(h.AmountPEN)=-4167.60
)
    THROW 52113,'El ajuste excepcional no conserva identidad y meses.',1;
IF EXISTS(
    SELECT 1 FROM (VALUES (2025,6289,5529235.30),(2026,29071,19718962.45)) expected(Y,Lines,VN)
    CROSS APPLY (
        SELECT COUNT_BIG(*) Lines,SUM(h.AmountPEN) VN
        FROM dbo.HistoricalSalesLines h JOIN dbo.HistoricalOrderReferenceLines l
            ON l.SourceDataset=h.SourceDataset AND l.SourceRow=h.SourceRow WHERE h.SourceYear=expected.Y
    ) actual WHERE actual.Lines<>expected.Lines OR actual.VN<>expected.VN
)
    THROW 52114,'Los importes vinculados no concilian.',1;

SELECT ReferenceYear Anio,ReferenceMonth Mes,COUNT(*) Referencias,SUM(CONVERT(int,IsAdjustment)) Ajustes
FROM dbo.HistoricalOrderReferences GROUP BY ReferenceYear,ReferenceMonth ORDER BY 1,2;
SELECT Document,Number,ReferenceDate FROM dbo.HistoricalOrderReferences WHERE Document='CFN01002062';
SELECT SourceYear,COUNT_BIG(*) Lines,SUM(AmountPEN) Net,CHECKSUM_AGG(BINARY_CHECKSUM(*)) Signature FROM dbo.HistoricalSalesLines GROUP BY SourceYear;
SELECT COUNT(*) Orders,CHECKSUM_AGG(BINARY_CHECKSUM(*)) Signature FROM dbo.Orders;
