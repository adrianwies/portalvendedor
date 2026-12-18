SET XACT_ABORT ON; SET NOCOUNT ON; SET QUOTED_IDENTIFIER ON; SET ANSI_NULLS ON; SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON; SET CONCAT_NULL_YIELDS_NULL ON; SET ARITHABORT ON; SET NUMERIC_ROUNDABORT OFF;
DECLARE @snapshot nvarchar(max)=(SELECT BulkColumn FROM OPENROWSET(BULK '/tmp/consolidacion-cartera-2026-12-16.json',SINGLE_CLOB) source);
DECLARE @date date='2026-12-16';
SELECT ClientId,SellerId INTO #candidates FROM OPENJSON(@snapshot,'$.Candidates')
WITH(ClientId int '$.ClientId',SellerId int '$.SellerId');
DECLARE @operation bigint=(SELECT TOP (1) o.Id FROM dbo.CommercialPortfolioOperations o
    WHERE o.EffectiveDate=@date AND o.Reason LIKE N'%471%' ORDER BY o.Id DESC);
IF @operation IS NULL OR (SELECT COUNT(*) FROM dbo.CommercialPortfolioChanges WHERE OperationId=@operation)<>471
    THROW 51200,N'No existe una consolidación íntegra de 471 clientes.',1;
IF EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio(@date) p JOIN #candidates c ON c.ClientId=p.ClientId
          WHERE p.AssignmentOperationId<>@operation OR p.SellerUserId<>c.SellerId)
    THROW 51201,N'La cartera consolidada no coincide con el respaldo.',1;
IF EXISTS(SELECT 1 FROM dbo.CommercialPortfolioOperations WHERE ReversesId=@operation)
    THROW 51202,N'Quedó guardada una reversión temporal.',1;

SELECT m.* INTO #current FROM dbo.fn_CommercialMovements('2025-01-01','2027-01-01',@date,0) m;
IF (SELECT COUNT(*) FROM #current)<>35360 THROW 51203,N'Cambiaron los 35,360 movimientos históricos.',1;
IF (SELECT COUNT(*) FROM #current WHERE SaleAtLocal>='2026-11-01' AND SaleAtLocal<'2026-12-01')<>2985
   OR (SELECT SUM(Amount) FROM #current WHERE SaleAtLocal>='2026-11-01' AND SaleAtLocal<'2026-12-01')<>2459697.42
    THROW 51204,N'Noviembre de 2026 cambió.',1;
IF (SELECT COUNT(*) FROM #current b JOIN #candidates c ON c.ClientId=b.PortfolioClientId
    WHERE b.PortfolioTransferEligible=1 AND NOT (YEAR(b.SaleAtLocal)=2025 AND EXISTS(
        SELECT 1 FROM dbo.CommercialHistoricalBatchAttribution fixed WHERE fixed.SourceDataset=b.SourceDataset
        AND fixed.SourceRow=b.SourceRow AND fixed.FixedColumnKey IS NULL)))<>3971
    THROW 51205,N'Cambiaron los 3,971 movimientos protegidos.',1;
IF (SELECT SUM(b.Amount) FROM #current b JOIN #candidates c ON c.ClientId=b.PortfolioClientId
    WHERE b.PortfolioTransferEligible=1 AND NOT (YEAR(b.SaleAtLocal)=2025 AND EXISTS(
        SELECT 1 FROM dbo.CommercialHistoricalBatchAttribution fixed WHERE fixed.SourceDataset=b.SourceDataset
        AND fixed.SourceRow=b.SourceRow AND fixed.FixedColumnKey IS NULL)))<>1513156.31
    THROW 51206,N'Cambió el importe protegido.',1;

BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @actor int=(SELECT Id FROM dbo.Users WHERE UserName='admin');
    INSERT dbo.CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId,ReversesId)
    VALUES(@date,N'Postcheck temporal de reversión',@actor,@operation);
    DECLARE @reverse bigint=SCOPE_IDENTITY();
    INSERT dbo.CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment)
    SELECT @reverse,c.ClientId,c.SellerId,c.SellerId,1,0 FROM #candidates c;
    IF EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio(@date) p JOIN #candidates c ON c.ClientId=p.ClientId
              WHERE p.AssignmentOperationId IS NOT NULL OR p.SellerUserId<>c.SellerId)
        THROW 51207,N'La reversión no recuperó el estado implícito.',1;
    IF EXISTS(SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM #current EXCEPT
              SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM dbo.fn_CommercialMovements('2025-01-01','2027-01-01',@date,0))
       OR EXISTS(SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM dbo.fn_CommercialMovements('2025-01-01','2027-01-01',@date,0) EXCEPT
                 SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM #current)
        THROW 51208,N'La reversión cambió resultados comerciales.',1;
    ROLLBACK;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT>0 ROLLBACK;
    THROW;
END CATCH;
SELECT @operation OperationId,471 ConsolidatedClients,3971 ProtectedMovements,
    CAST(1513156.31 AS decimal(19,2)) ProtectedAmount,2985 NovemberMovements,
    CAST(2459697.42 AS decimal(19,2)) NovemberAmount,CAST(0.00 AS decimal(19,2)) CommercialDifference;
