-- Run after loading and reconciling the final files and confirming the portfolio.
-- The expected amounts are acceptance assertions, never inputs to the application.
SET NOCOUNT ON;
DECLARE @portfolio date=CONVERT(date,DATEADD(hour,-5,SYSUTCDATETIME()));
WITH source AS (
    SELECT 2025 Year,ColumnKey,Amount FROM dbo.fn_CommercialMovements('20251101','20251201',@portfolio,0)
    UNION ALL
    SELECT 2026 Year,ColumnKey,Amount FROM dbo.fn_CommercialMovements('20261101','20261201',@portfolio,0)
), totals AS (
    SELECT Year,ISNULL(ColumnKey,'TOTAL') ColumnKey,SUM(Amount) Amount
    FROM source GROUP BY GROUPING SETS ((Year),(Year,ColumnKey))
), expected AS (
    SELECT * FROM (VALUES
        (2025,N'Total',N'TOTAL',2771140.50),(2026,N'Total',N'TOTAL',2459697.42),
        (2025,N'Alejandra',N'USER:ALEJANDRA',116919.92),(2026,N'Alejandra',N'USER:ALEJANDRA',94826.63),
        (2025,N'Antonio',N'USER:ANTONIO',8704.86),(2025,N'Otros',N'BRAND:OTROS',5900.08),
        (2026,N'Otros',N'BRAND:OTROS',-2020.03),(2025,N'Alimentos',N'BRAND:ALIMENTOS',410402.65)
    ) x(Year,Concept,ColumnKey,Amount)
)
SELECT e.Year,e.Concept,e.Amount Expected,t.Amount Actual,t.Amount-e.Amount Difference,
       CASE WHEN t.Amount=e.Amount THEN 'OK' WHEN t.Amount IS NULL THEN 'SIN DATOS' ELSE 'REVISAR' END Result
FROM expected e
LEFT JOIN dbo.Users u ON e.ColumnKey=CONCAT('USER:',UPPER(u.UserName))
LEFT JOIN totals t ON t.Year=e.Year AND t.ColumnKey=CASE WHEN u.Id IS NOT NULL THEN CONCAT('USER:',u.Id) ELSE e.ColumnKey END
ORDER BY e.Year,e.Concept;
