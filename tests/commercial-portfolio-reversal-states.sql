SET XACT_ABORT ON;
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @actor int=(SELECT TOP (1) Id FROM dbo.Users WHERE Role='Admin' AND Active=1 ORDER BY Id);
    DECLARE @a int=(SELECT TOP (1) Id FROM dbo.Users WHERE Role='Seller' AND Active=1 ORDER BY Id);
    DECLARE @b int=(SELECT TOP (1) Id FROM dbo.Users WHERE Role='Seller' AND Active=1 AND Id<>@a ORDER BY Id);
    IF @actor IS NULL OR @a IS NULL OR @b IS NULL THROW 51000,N'Faltan usuarios temporales para la prueba.',1;

    DECLARE @suffix varchar(24)=REPLACE(CONVERT(varchar(36),NEWID()),'-','');
    DECLARE @implicit int,@assigned int,@unassigned int,@untouched int;
    INSERT dbo.Clients(Code,Name,Ruc) VALUES(CONCAT('REV-I-',@suffix),N'Reversión implícita',CONCAT('RI',RIGHT(@suffix,8))); SET @implicit=SCOPE_IDENTITY();
    INSERT dbo.Clients(Code,Name,Ruc) VALUES(CONCAT('REV-A-',@suffix),N'Reversión asignada',CONCAT('RA',RIGHT(@suffix,8))); SET @assigned=SCOPE_IDENTITY();
    INSERT dbo.Clients(Code,Name,Ruc) VALUES(CONCAT('REV-U-',@suffix),N'Reversión sin responsable',CONCAT('RU',RIGHT(@suffix,8))); SET @unassigned=SCOPE_IDENTITY();
    INSERT dbo.Clients(Code,Name,Ruc) VALUES(CONCAT('REV-N-',@suffix),N'Cliente no seleccionado',CONCAT('RN',RIGHT(@suffix,8))); SET @untouched=SCOPE_IDENTITY();

    INSERT dbo.HistoricalClientSellerAssignments(SourceYear,ClientKey,ClientCode,ClientName,ClientNameNormalized,
        AssignedUserId,MatchStatus,ImportBatchId,UpdatedByUserId,UpdatedAt)
    SELECT 2025,CONCAT('REV-',v.ClientId),c.Code,c.Name,UPPER(c.Name),@a,'MATCHED',NEWID(),@actor,'2025-12-31'
    FROM (VALUES(@implicit),(@assigned),(@unassigned),(@untouched)) v(ClientId) JOIN dbo.Clients c ON c.Id=v.ClientId;

    DECLARE @seed bigint,@transfer bigint,@reverse bigint;
    INSERT dbo.CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId) VALUES('2026-01-01',N'Preparar estados explícitos',@actor);
    SET @seed=SCOPE_IDENTITY();
    INSERT dbo.CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment)
    VALUES(@seed,@assigned,@a,@a,0,1),(@seed,@unassigned,@a,NULL,0,1);

    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('2026-01-02') WHERE ClientId=@implicit AND SellerUserId=@a AND AssignmentOperationId IS NULL)
        THROW 51001,N'No se distinguió el estado implícito.',1;
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('2026-01-02') WHERE ClientId=@assigned AND SellerUserId=@a AND AssignmentOperationId=@seed)
        THROW 51002,N'No se distinguió el responsable explícito.',1;
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('2026-01-02') WHERE ClientId=@unassigned AND SellerUserId IS NULL AND AssignmentOperationId=@seed)
        THROW 51003,N'No se distinguió la desasignación explícita.',1;

    INSERT dbo.CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId) VALUES('2026-02-01',N'Transferencia múltiple temporal',@actor);
    SET @transfer=SCOPE_IDENTITY();
    INSERT dbo.CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment)
    VALUES(@transfer,@implicit,@a,@b,0,1),(@transfer,@assigned,@a,@b,1,1),(@transfer,@unassigned,NULL,@b,1,1);

    INSERT dbo.CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId,ReversesId) VALUES('2026-02-02',N'Reversión exacta temporal',@actor,@transfer);
    SET @reverse=SCOPE_IDENTITY();
    INSERT dbo.CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment)
    VALUES(@reverse,@implicit,@b,@a,1,0),(@reverse,@assigned,@b,@a,1,1),(@reverse,@unassigned,@b,NULL,1,1);

    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('2026-02-02') WHERE ClientId=@implicit AND SellerUserId=@a AND AssignmentOperationId IS NULL)
        THROW 51004,N'La reversión no recuperó el respaldo implícito.',1;
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('2026-02-02') WHERE ClientId=@assigned AND SellerUserId=@a AND AssignmentOperationId=@reverse)
        THROW 51005,N'La reversión no recuperó el responsable explícito.',1;
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('2026-02-02') WHERE ClientId=@unassigned AND SellerUserId IS NULL AND AssignmentOperationId=@reverse)
        THROW 51006,N'La reversión no recuperó la desasignación explícita.',1;
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('2026-02-02') WHERE ClientId=@untouched AND SellerUserId=@a AND AssignmentOperationId IS NULL)
        THROW 51007,N'Se alteró un cliente no seleccionado.',1;

    DECLARE @future bigint,@successive bigint;
    INSERT dbo.CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId) VALUES('2027-01-01',N'Transferencia futura',@actor); SET @future=SCOPE_IDENTITY();
    INSERT dbo.CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment)
    VALUES(@future,@assigned,@a,@b,1,1);
    INSERT dbo.CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId) VALUES('2027-02-01',N'Transferencia sucesiva',@actor); SET @successive=SCOPE_IDENTITY();
    INSERT dbo.CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment)
    VALUES(@successive,@assigned,@b,NULL,1,1);
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('2026-12-31') WHERE ClientId=@assigned AND SellerUserId=@a)
       OR NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('2027-01-01') WHERE ClientId=@assigned AND SellerUserId=@b)
       OR NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('2027-02-01') WHERE ClientId=@assigned AND SellerUserId IS NULL AND AssignmentOperationId=@successive)
        THROW 51008,N'Las vigencias futuras o sucesivas son incorrectas.',1;

    IF NOT EXISTS(SELECT 1 FROM dbo.CommercialPortfolioChanges WHERE OperationId=@transfer AND ClientId=@implicit AND PreviousHasAssignment=0)
       OR NOT EXISTS(SELECT 1 FROM dbo.CommercialPortfolioOperations WHERE Id=@reverse AND ReversesId=@transfer)
        THROW 51009,N'La auditoría de estados o reversión quedó incompleta.',1;

    ROLLBACK;
    PRINT N'OK: tres estados, transferencia múltiple, reparto, vigencias, sucesión, no seleccionados y auditoría.';
END TRY
BEGIN CATCH
    IF @@TRANCOUNT>0 ROLLBACK;
    THROW;
END CATCH;
