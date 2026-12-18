SET XACT_ABORT ON;
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;

DECLARE @snapshot nvarchar(max)=(SELECT BulkColumn FROM OPENROWSET(BULK '/tmp/consolidacion-cartera-2026-12-16.json',SINGLE_CLOB) source);
DECLARE @portfolioDate date=TRY_CONVERT(date,JSON_VALUE(@snapshot,'$.portfolioDate'));
IF @portfolioDate<>'2026-12-16' THROW 51100,N'El respaldo no corresponde al corte validado.',1;

SELECT ClientId,SellerId,PreviousUserId,AssignmentOperationId
INTO #candidates
FROM OPENJSON(@snapshot,'$.Candidates') WITH(
    ClientId int '$.ClientId',SellerId int '$.SellerId',PreviousUserId int '$.PreviousUserId',AssignmentOperationId bigint '$.AssignmentOperationId');
CREATE UNIQUE CLUSTERED INDEX IX_Candidates ON #candidates(ClientId);
IF (SELECT COUNT(*) FROM #candidates)<>471 THROW 51101,N'El respaldo no contiene exactamente 471 clientes.',1;
IF EXISTS(SELECT 1 FROM #candidates WHERE PreviousUserId IS NOT NULL OR AssignmentOperationId IS NOT NULL)
    THROW 51102,N'El respaldo ya no representa clientes sin asignación explícita.',1;
IF (SELECT COUNT(*) FROM OPENJSON(@snapshot,'$.Conflicts'))<>37 THROW 51103,N'Cambió el conjunto de 37 conflictos.',1;
IF (SELECT COUNT(*) FROM OPENJSON(@snapshot,'$.Unidentified'))<>19 THROW 51104,N'Cambió el conjunto de 19 códigos pendientes.',1;
IF EXISTS(
    SELECT 1 FROM #candidates c LEFT JOIN dbo.fn_CommercialPortfolio(@portfolioDate) p ON p.ClientId=c.ClientId
    WHERE p.ClientId IS NULL OR p.AssignmentOperationId IS NOT NULL OR p.SellerUserId<>c.SellerId)
    THROW 51105,N'La cartera actual no coincide con el respaldo previo.',1;

SELECT m.* INTO #before
FROM dbo.fn_CommercialMovements('2025-01-01','2027-01-01',@portfolioDate,0) m;
CREATE UNIQUE CLUSTERED INDEX IX_Before ON #before(SourceDataset,SourceRow);
IF (SELECT COUNT(*) FROM #before)<>35360 THROW 51106,N'Cambiaron los movimientos históricos protegidos.',1;
IF (SELECT COUNT(*) FROM #before b JOIN #candidates c ON c.ClientId=b.PortfolioClientId
    WHERE b.PortfolioTransferEligible=1 AND NOT (YEAR(b.SaleAtLocal)=2025 AND EXISTS(
        SELECT 1 FROM dbo.CommercialHistoricalBatchAttribution fixed
        WHERE fixed.SourceDataset=b.SourceDataset AND fixed.SourceRow=b.SourceRow AND fixed.FixedColumnKey IS NULL)))<>3971
    THROW 51107,N'El conjunto protegido no contiene 3,971 movimientos.',1;
IF (SELECT COALESCE(SUM(b.Amount),0) FROM #before b JOIN #candidates c ON c.ClientId=b.PortfolioClientId
    WHERE b.PortfolioTransferEligible=1 AND NOT (YEAR(b.SaleAtLocal)=2025 AND EXISTS(
        SELECT 1 FROM dbo.CommercialHistoricalBatchAttribution fixed
        WHERE fixed.SourceDataset=b.SourceDataset AND fixed.SourceRow=b.SourceRow AND fixed.FixedColumnKey IS NULL)))<>1513156.31
    THROW 51108,N'El conjunto protegido no suma S/ 1,513,156.31.',1;
IF (SELECT COUNT(*) FROM #before WHERE SaleAtLocal>='2026-11-01' AND SaleAtLocal<'2026-12-01')<>2985
   OR (SELECT SUM(Amount) FROM #before WHERE SaleAtLocal>='2026-11-01' AND SaleAtLocal<'2026-12-01')<>2459697.42
    THROW 51109,N'Noviembre de 2026 no conserva 2,985 movimientos y S/ 2,459,697.42.',1;

BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @actor int=(SELECT TOP (1) Id FROM dbo.Users WHERE UserName='admin' AND Active=1 AND Role='Admin');
    IF @actor IS NULL THROW 51110,N'No existe el administrador local para auditar la consolidación.',1;
    INSERT dbo.CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId)
    VALUES(@portfolioDate,N'Consolidación definitiva de 471 clientes validada contra respaldo 2026-12-16',@actor);
    DECLARE @operation bigint=SCOPE_IDENTITY();
    INSERT dbo.CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment)
    SELECT @operation,c.ClientId,c.SellerId,c.SellerId,0,1 FROM #candidates c;
    IF @@ROWCOUNT<>471 THROW 51111,N'No se registraron los 471 cambios de cartera.',1;

    SELECT m.* INTO #after
    FROM dbo.fn_CommercialMovements('2025-01-01','2027-01-01',@portfolioDate,0) m;
    CREATE UNIQUE CLUSTERED INDEX IX_After ON #after(SourceDataset,SourceRow);
    IF EXISTS(SELECT SourceDataset,SourceRow,SaleAtLocal,InvoiceNumber,ClientCode,ClientName,ProductCode,ProductDescription,
                    OriginalSellerCode,OriginalSellerName,Amount,Category,OriginalUserId,ColumnKey,PortfolioClientId,PortfolioTransferEligible FROM #before
              EXCEPT
              SELECT SourceDataset,SourceRow,SaleAtLocal,InvoiceNumber,ClientCode,ClientName,ProductCode,ProductDescription,
                    OriginalSellerCode,OriginalSellerName,Amount,Category,OriginalUserId,ColumnKey,PortfolioClientId,PortfolioTransferEligible FROM #after)
       OR EXISTS(SELECT SourceDataset,SourceRow,SaleAtLocal,InvoiceNumber,ClientCode,ClientName,ProductCode,ProductDescription,
                    OriginalSellerCode,OriginalSellerName,Amount,Category,OriginalUserId,ColumnKey,PortfolioClientId,PortfolioTransferEligible FROM #after
              EXCEPT
              SELECT SourceDataset,SourceRow,SaleAtLocal,InvoiceNumber,ClientCode,ClientName,ProductCode,ProductDescription,
                    OriginalSellerCode,OriginalSellerName,Amount,Category,OriginalUserId,ColumnKey,PortfolioClientId,PortfolioTransferEligible FROM #before)
    BEGIN
        SELECT TOP (20) b.SourceDataset,b.SourceRow,b.ClientCode,b.OriginalSellerCode,
            b.ColumnKey BeforeColumn,a.ColumnKey AfterColumn,b.PortfolioUserId BeforeUser,a.PortfolioUserId AfterUser,
            b.Amount BeforeAmount,a.Amount AfterAmount
        FROM #before b JOIN #after a ON a.SourceDataset=b.SourceDataset AND a.SourceRow=b.SourceRow
        WHERE ISNULL(b.ColumnKey,'')<>ISNULL(a.ColumnKey,'') OR ISNULL(b.PortfolioUserId,0)<>ISNULL(a.PortfolioUserId,0)
            OR b.Amount<>a.Amount;
        THROW 51112,N'La consolidación cambió resultados comerciales; diferencia distinta de S/ 0.00.',1;
    END;
    IF (SELECT COUNT(*) FROM #after)<>35360 OR (SELECT SUM(Amount) FROM #after)<>(SELECT SUM(Amount) FROM #before)
        THROW 51113,N'La consolidación alteró movimientos o importes.',1;

    -- La reversión y la reasignación de códigos se prueban después de un savepoint y nunca quedan guardadas.
    SAVE TRANSACTION temporary_validation;
    INSERT dbo.CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId,ReversesId)
    VALUES(@portfolioDate,N'Validación temporal de reversión exacta',@actor,@operation);
    DECLARE @reverse bigint=SCOPE_IDENTITY();
    INSERT dbo.CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment)
    SELECT @reverse,c.ClientId,c.SellerId,c.SellerId,1,0 FROM #candidates c;
    IF EXISTS(SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM #before
              EXCEPT SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM dbo.fn_CommercialMovements('2025-01-01','2027-01-01',@portfolioDate,0))
       OR EXISTS(SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM dbo.fn_CommercialMovements('2025-01-01','2027-01-01',@portfolioDate,0)
                 EXCEPT SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM #before)
        THROW 51114,N'La reversión temporal no recuperó exactamente el estado comercial previo.',1;
    IF EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio(@portfolioDate) p JOIN #candidates c ON c.ClientId=p.ClientId
              WHERE p.AssignmentOperationId IS NOT NULL OR p.SellerUserId<>c.SellerId)
        THROW 51115,N'La reversión temporal no recuperó el respaldo por código.',1;
    ROLLBACK TRANSACTION temporary_validation;

    SAVE TRANSACTION temporary_code_validation;
    DECLARE @testCode varchar(30),@oldCodeUser int,@newCodeUser int;
    SELECT TOP (1) @testCode=x.SellerCode,@oldCodeUser=MIN(x.UserId)
    FROM dbo.UserSellerCodes x
    JOIN #before b ON b.OriginalSellerCode=x.SellerCode AND b.PortfolioTransferEligible=1
    JOIN #candidates c ON c.ClientId=b.PortfolioClientId
    GROUP BY x.SellerCode HAVING COUNT(DISTINCT x.UserId)=1;
    SELECT TOP (1) @newCodeUser=u.Id FROM dbo.Users u
    WHERE u.Role='Seller' AND u.Active=1 AND u.Id<>@oldCodeUser
      AND NOT EXISTS(SELECT 1 FROM dbo.UserSellerCodes x WHERE x.SellerCode=@testCode AND x.UserId=u.Id)
    ORDER BY u.Id;
    IF @testCode IS NULL OR @newCodeUser IS NULL THROW 51118,N'No se encontró un código apto para la prueba temporal de reasignación.',1;
    UPDATE dbo.UserSellerCodes SET UserId=@newCodeUser WHERE SellerCode=@testCode AND UserId=@oldCodeUser;
    IF EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio(@portfolioDate) p JOIN #candidates c ON c.ClientId=p.ClientId
              WHERE p.AssignmentOperationId<>@operation OR p.SellerUserId<>c.SellerId)
        THROW 51119,N'Reasignar un código alteró la cartera consolidada.',1;
    IF EXISTS(
        SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM #after
        WHERE PortfolioTransferEligible=1 AND PortfolioClientId IN(SELECT ClientId FROM #candidates)
        EXCEPT
        SELECT SourceDataset,SourceRow,ColumnKey,Amount
        FROM dbo.fn_CommercialMovements('2025-01-01','2027-01-01',@portfolioDate,0)
        WHERE PortfolioTransferEligible=1 AND PortfolioClientId IN(SELECT ClientId FROM #candidates))
        THROW 51120,N'Reasignar un código alteró movimientos protegidos de clientes consolidados.',1;
    ROLLBACK TRANSACTION temporary_code_validation;

    IF (SELECT COUNT(*) FROM dbo.CommercialPortfolioChanges WHERE OperationId=@operation)<>471
       OR EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio(@portfolioDate) p JOIN #candidates c ON c.ClientId=p.ClientId
                 WHERE p.AssignmentOperationId<>@operation OR p.SellerUserId<>c.SellerId)
        THROW 51116,N'La consolidación no quedó íntegra después de las pruebas temporales.',1;
    IF EXISTS(SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM #after
              EXCEPT SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM dbo.fn_CommercialMovements('2025-01-01','2027-01-01',@portfolioDate,0))
       OR EXISTS(SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM dbo.fn_CommercialMovements('2025-01-01','2027-01-01',@portfolioDate,0)
                 EXCEPT SELECT SourceDataset,SourceRow,ColumnKey,Amount FROM #after)
        THROW 51117,N'Los resultados comerciales cambiaron después de validar la reversión.',1;

    COMMIT;
    SELECT @operation OperationId,(SELECT COUNT(*) FROM #candidates) ConsolidatedClients,
        (SELECT COUNT(*) FROM #before b JOIN #candidates c ON c.ClientId=b.PortfolioClientId
         WHERE b.PortfolioTransferEligible=1 AND NOT (YEAR(b.SaleAtLocal)=2025 AND EXISTS(
            SELECT 1 FROM dbo.CommercialHistoricalBatchAttribution fixed WHERE fixed.SourceDataset=b.SourceDataset
            AND fixed.SourceRow=b.SourceRow AND fixed.FixedColumnKey IS NULL))) ProtectedMovements,
        (SELECT SUM(b.Amount) FROM #before b JOIN #candidates c ON c.ClientId=b.PortfolioClientId
         WHERE b.PortfolioTransferEligible=1 AND NOT (YEAR(b.SaleAtLocal)=2025 AND EXISTS(
            SELECT 1 FROM dbo.CommercialHistoricalBatchAttribution fixed WHERE fixed.SourceDataset=b.SourceDataset
            AND fixed.SourceRow=b.SourceRow AND fixed.FixedColumnKey IS NULL))) ProtectedAmount,
        CAST(0.00 AS decimal(19,2)) CommercialDifference;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT>0 ROLLBACK;
    THROW;
END CATCH;
