-- Run only in an Airy development database. All fixture data is rolled back.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;
BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @suffix varchar(12)=LEFT(REPLACE(CONVERT(varchar(36),NEWID()),'-',''),12);
    DECLARE @a int,@b int,@new int,@c1 int,@c2 int,@c3 int,@c4 int,@c5 int;
    DECLARE @oldCode varchar(30)=CONCAT('TEST_A_',@suffix),@secondCode varchar(30)=CONCAT('TEST_A2_',@suffix),
        @newCode varchar(30)=CONCAT('TEST_B_',@suffix),@retail varchar(30)=CONCAT('TEST_R_',@suffix),@office varchar(30)=CONCAT('TEST_O_',@suffix);
    DECLARE @dataset varchar(80)=CONCAT('TEST_',@suffix);
    INSERT Users(UserName,PasswordHash,Role) VALUES(CONCAT('test_a_',@suffix),'test-fixture','Seller'); SET @a=SCOPE_IDENTITY();
    INSERT Users(UserName,PasswordHash,Role) VALUES(CONCAT('test_b_',@suffix),'test-fixture','Seller'); SET @b=SCOPE_IDENTITY();
    INSERT Users(UserName,PasswordHash,Role) VALUES(CONCAT('test_new_',@suffix),'test-fixture','Seller'); SET @new=SCOPE_IDENTITY();
    INSERT Sellers(Code,Name) VALUES(@oldCode,'A'),(@secondCode,'A2'),(@newCode,'B'),(@retail,'R'),(@office,'O');
    INSERT UserSellerCodes(UserId,SellerCode) VALUES(@a,@oldCode),(@a,@secondCode),(@b,@newCode);
    DECLARE @retailGroup int=(SELECT TOP 1 Id FROM SalesTrackingGroups WHERE UPPER(Name)='RETAIL');
    DECLARE @officeGroup int=(SELECT TOP 1 Id FROM SalesTrackingGroups WHERE UPPER(Name)='OFICINA');
    IF @retailGroup IS NULL BEGIN INSERT SalesTrackingGroups(Name,GroupType) VALUES('AUTOSERVICIOS','Retail'); SET @retailGroup=SCOPE_IDENTITY(); END;
    IF @officeGroup IS NULL BEGIN INSERT SalesTrackingGroups(Name,GroupType) VALUES('OFICINA','Seller'); SET @officeGroup=SCOPE_IDENTITY(); END;
    INSERT SalesTrackingGroupCodes(GroupId,SellerCode,UpdatedByUserId) VALUES(@retailGroup,@retail,@a),(@officeGroup,@office,@a);
    INSERT Clients(Code,Name,Ruc) VALUES(CONCAT('T1_',@suffix),'Prueba uno',CONCAT('T1',@suffix)); SET @c1=SCOPE_IDENTITY();
    INSERT Clients(Code,Name,Ruc) VALUES(CONCAT('T2_',@suffix),'Prueba dos',CONCAT('T2',@suffix)); SET @c2=SCOPE_IDENTITY();
    INSERT Clients(Code,Name,Ruc) VALUES(CONCAT('T3_',@suffix),'Prueba tres',CONCAT('T3',@suffix)); SET @c3=SCOPE_IDENTITY();
    INSERT Clients(Code,Name,Ruc) VALUES(CONCAT('T4_',@suffix),'Sin asignar',CONCAT('T4',@suffix)); SET @c4=SCOPE_IDENTITY();
    INSERT Clients(Code,Name,Ruc) VALUES(CONCAT('T5_',@suffix),'Sin histórico',CONCAT('T5',@suffix)); SET @c5=SCOPE_IDENTITY();
    DECLARE @initial bigint,@changed bigint,@reverse bigint;
    INSERT CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId) VALUES('20240101','Asignación inicial',@a); SET @initial=SCOPE_IDENTITY();
    INSERT CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId)
        VALUES(@initial,@c1,NULL,@a),(@initial,@c2,NULL,@b),(@initial,@c3,NULL,@a),(@initial,@c5,NULL,@a);
    INSERT HistoricalSalesLines(SourceDataset,SourceRow,SourceYear,SourceMonth,FamilyCode,FamilyName,BrandGroup,CategoryGroup,
        ProductCode,ProductDescription,SellerCode,SellerDescription,GlobalSeller,ClientCode,ClientName,InvoiceNumber,
        Quantity,NetSales,AmountPEN,Margin,SaleAtLocal,ReasonCode,ReasonDescription,Uom,PackFactor,Boxes,Units,
        Cost,WarehouseCode,SourceStockBoxes,SourceStockUnits,SoldUnits,TimeEstimated)
    SELECT @dataset,v.RowId,2088,11,'','','',v.Category,'TEST','Prueba',v.Seller,'Original','',
        c.Code,c.Name,CONCAT('TEST-',@suffix,'-',v.RowId),1,v.Amount,v.Amount,0,'2088-11-30T12:00:00','','','UN',1,0,1,0,'',0,0,1,1
    FROM (VALUES
        (1,@c1,@oldCode,'LICORES',100),(2,@c1,@secondCode,'LICORES',-20),
        (3,@c2,@newCode,'LICORES',50),(4,@c3,@oldCode,'LICORES',25),
        (5,@c1,@oldCode,'MENAJE',11),(6,@c1,@oldCode,'ALIMENTOS',14),
        (7,@c1,@oldCode,'ART.LIMPIEZA',21),(8,@c1,@retail,'LICORES',31),
        (9,@c1,@office,'LICORES',41),(10,@c4,'TEST_UNLINKED','LICORES',9),
        (11,@c4,@oldCode,'SIN CATEGORIA',7),(12,@c1,@oldCode,'OTROS',-2),
        (13,@c1,@office,'ALIMENTOS',5),(14,@c1,@office,'ART.LIMPIEZA',6),
        (15,@c1,@office,'MENAJE',7),(16,@c1,@retail,'ALIMENTOS',8),
        (17,@c1,@retail,'MENAJE',9),(18,@c1,@retail,'ART.LIMPIEZA',10)
    ) v(RowId,ClientId,Seller,Category,Amount) JOIN Clients c ON c.Id=v.ClientId;

    DECLARE @before decimal(19,2)=(SELECT SUM(Amount) FROM dbo.fn_CommercialHistorical('20881101','20881201','20881130',0,N'[]') WHERE SourceDataset=@dataset);
    IF @before<>332 THROW 51001,'Total original incorrecto',1;
    INSERT CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId) VALUES('20250101','Redistribución parcial',@a); SET @changed=SCOPE_IDENTITY();
    INSERT CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId)
        VALUES(@changed,@c1,@a,@b),(@changed,@c2,@b,@a),(@changed,@c5,@a,@new);
    SELECT * INTO #actual FROM dbo.fn_CommercialHistorical('20881101','20881201','20250101',0,N'[]') WHERE SourceDataset=@dataset;
    IF (SELECT SUM(Amount) FROM #actual)<>@before OR (SELECT COUNT(*) FROM #actual)<>18 THROW 51002,'Se duplicaron o perdieron movimientos',1;
    IF (SELECT SUM(Amount) FROM #actual WHERE ColumnKey=CONCAT('USER:',@a))<>75 OR
       (SELECT SUM(Amount) FROM #actual WHERE ColumnKey=CONCAT('USER:',@b))<>80 THROW 51003,'Transferencia o códigos múltiples incorrectos',1;
    IF (SELECT SUM(Amount) FROM #actual WHERE ColumnKey='BRAND:ALIMENTOS')<>42 OR
       (SELECT SUM(Amount) FROM #actual WHERE ColumnKey='BRAND:LIMPIEZA')<>31 OR
       (SELECT SUM(Amount) FROM #actual WHERE ColumnKey='BRAND:AUTOSERVICIOS')<>31 OR
       (SELECT SUM(Amount) FROM #actual WHERE ColumnKey='BRAND:OFICINA')<>59 OR
       (SELECT SUM(Amount) FROM #actual WHERE ColumnKey='BRAND:OTROS')<>-2 OR
       (SELECT SUM(Amount) FROM #actual WHERE ColumnKey='UNASSIGNED')<>9 OR
       (SELECT SUM(Amount) FROM #actual WHERE ColumnKey='UNCLASSIFIED')<>7 THROW 51004,'Clasificación incorrecta',1;
    IF EXISTS (
        SELECT SourceRow,ColumnKey,Category FROM #actual WHERE SourceRow IN (5,8,13,14,15,16,17,18)
        EXCEPT
        SELECT * FROM (VALUES
            (5,'BRAND:ALIMENTOS','ALIMENTOS'),(8,'BRAND:AUTOSERVICIOS','LICORES'),
            (13,'BRAND:OFICINA','ALIMENTOS'),(14,'BRAND:OFICINA','LIMPIEZA'),(15,'BRAND:OFICINA','ALIMENTOS'),
            (16,'BRAND:ALIMENTOS','ALIMENTOS'),(17,'BRAND:ALIMENTOS','ALIMENTOS'),(18,'BRAND:LIMPIEZA','LIMPIEZA')
        ) expected(SourceRow,ColumnKey,Category)
    ) THROW 51013,'Prioridad comercial incorrecta',1;
    DECLARE @transferProjection nvarchar(max)=(SELECT @c1 clientId,CAST(NULL AS int) sellerUserId FOR JSON PATH,INCLUDE_NULL_VALUES);
    IF EXISTS (
        SELECT SourceRow,Amount,
            CASE WHEN PortfolioClientId=@c1 AND PortfolioTransferEligible=1 THEN 'UNASSIGNED' ELSE ColumnKey END
        FROM #actual
        EXCEPT
        SELECT SourceRow,Amount,ColumnKey
        FROM dbo.fn_CommercialHistorical('20881101','20881201','20250101',0,@transferProjection)
        WHERE SourceDataset=@dataset
    ) THROW 51018,'La proyección por conjunto no coincide con la simulación histórica',1;
    IF NOT EXISTS (
        SELECT 1 FROM CommercialPortfolioOperations o JOIN CommercialPortfolioChanges d ON d.OperationId=o.Id
        WHERE o.Id=@changed AND o.ActorUserId=@a AND o.RecordedAt IS NOT NULL
          AND d.ClientId=@c1 AND d.PreviousUserId=@a AND d.SellerUserId=@b
    ) THROW 51014,'Auditoria de cartera incompleta',1;
    IF (SELECT SUM(Amount) FROM dbo.fn_CommercialHistorical('20881101','20881201','20250101',1,N'[]') WHERE SourceDataset=@dataset AND ColumnKey=CONCAT('USER:',@a))<>105 THROW 51005,'Vendedor original incorrecto',1;
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('20250101') WHERE ClientId=@c5 AND SellerUserId=@new)
       OR NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio('20241231') WHERE ClientId=@c5 AND SellerUserId=@a) THROW 51006,'Cartera a fecha incorrecta',1;
    DECLARE @period int,@snapshot nvarchar(max)=(SELECT ColumnKey,sum(Amount) Amount FROM #actual GROUP BY ColumnKey ORDER BY ColumnKey FOR JSON PATH);
    INSERT SalesTrackingPeriods(Year,Month,CutoffDate,Status,CreatedByUserId,UpdatedByUserId) VALUES(2088,11,'20881130','Closed',@a,@a); SET @period=SCOPE_IDENTITY();
    INSERT CommercialTrackingClosures(PeriodId,Version,Cutoff,ComparisonYear,PortfolioDate,RuleVersion,ActorUserId,ReportJson,PortfolioJson)
        VALUES(@period,1,'20881130',2087,'20881201',0,@a,@snapshot,N'[]');
    INSERT CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId,ReversesId) VALUES('20250102','Reversión',@a,@changed); SET @reverse=SCOPE_IDENTITY();
    INSERT CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId)
        SELECT @reverse,ClientId,SellerUserId,PreviousUserId FROM CommercialPortfolioChanges WHERE OperationId=@changed;
    IF (SELECT SUM(Amount) FROM dbo.fn_CommercialHistorical('20881101','20881201','20250102',0,N'[]') WHERE SourceDataset=@dataset AND ColumnKey=CONCAT('USER:',@a))<>105 THROW 51007,'Reversión incorrecta',1;
    IF NOT EXISTS(SELECT 1 FROM CommercialTrackingClosures WHERE PeriodId=@period AND Version=1 AND ReportJson=@snapshot) THROW 51008,'Se alteró el cierre previo',1;
    IF (SELECT SUM(Amount) FROM dbo.fn_CommercialMovements('20881101','20881201','20250101',0) WHERE SourceDataset=@dataset)<>@before
        THROW 51010,'El origen del seguimiento no coincide con el último día del mes',1;
    DECLARE @batch uniqueidentifier=NEWID(),@revision uniqueidentifier=NEWID(),@movement nvarchar(140)=CONCAT('TEST-',@suffix);
    INSERT CommercialHistoricalImports(Id,FileName,FileHash,ActorUserId)
        VALUES(@batch,'sintetico.xlsx',REPLICATE('A',64),@a),(@revision,'sintetico-corregido.xlsx',REPLICATE('B',64),@a);
    INSERT CommercialHistoricalImportRows(BatchId,Line,MovementKey,PayloadHash,DataJson,Amount,SaleDate)
        VALUES(@batch,1,@movement,REPLICATE('A',64),N'{"vn":100,"soles":110}',100,'20881130'),
              (@revision,2,@movement,REPLICATE('B',64),N'{"vn":-20,"soles":-22}',-20,'20881130');
    INSERT CommercialHistoricalMovementVersions VALUES(@dataset,1,@movement,REPLICATE('A',64),@batch,1);
    IF NOT EXISTS(SELECT 1 FROM CommercialHistoricalMovementVersions WHERE MovementKey=@movement AND PayloadHash=REPLICATE('A',64) AND Active=1)
        THROW 51011,'No se identificó la versión duplicada',1;
    UPDATE CommercialHistoricalMovementVersions SET Active=0 WHERE MovementKey=@movement;
    INSERT CommercialHistoricalMovementVersions VALUES(@dataset,2,@movement,REPLICATE('B',64),@revision,1);
    IF EXISTS(SELECT 1 FROM dbo.vw_CommercialEffectiveHistorical WHERE SourceDataset=@dataset AND SourceRow=1)
       OR NOT EXISTS(SELECT 1 FROM dbo.HistoricalSalesLines WHERE SourceDataset=@dataset AND SourceRow=1)
        THROW 51012,'La revisión no preservó el movimiento original',1;
    UPDATE Users SET Active=0 WHERE Id=@new;
    IF EXISTS(SELECT 1 FROM Users WHERE Id=@new AND Active=1) THROW 51009,'La cuenta sin cartera no se pudo desactivar',1;
    DECLARE @legacyDataset varchar(80)='AIRY_HIST_2026_VN_20261210';
    DECLARE @legacyRow int=2147483600;
    INSERT HistoricalSalesLines(SourceDataset,SourceRow,SourceYear,SourceMonth,FamilyCode,FamilyName,BrandGroup,CategoryGroup,
        ProductCode,ProductDescription,SellerCode,SellerDescription,GlobalSeller,ClientCode,ClientName,InvoiceNumber,
        Quantity,NetSales,AmountPEN,Margin,SaleAtLocal,ReasonCode,ReasonDescription,Uom,PackFactor,Boxes,Units,
        Cost,WarehouseCode,SourceStockBoxes,SourceStockUnits,SoldUnits,TimeEstimated)
    SELECT @legacyDataset,@legacyRow,2088,11,'','','','LICORES','TEST','Prueba legado',@oldCode,'Original','',
        c.Code,c.Name,@movement,1,100,100,0,'2088-11-30T12:00:00','','','UN',1,0,1,0,'',0,0,1,1
    FROM Clients c WHERE c.Id=@c1;
    INSERT CommercialHistoricalBatchAttribution(SourceDataset,SourceRow,FixedColumnKey,ApplyFixedInOriginal)
        VALUES(@legacyDataset,@legacyRow,'BRAND:OTROS',1);
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialHistorical('20881101','20881201','20250101',0,N'[]')
        WHERE SourceDataset=@legacyDataset AND SourceRow=@legacyRow AND ColumnKey=CONCAT('USER:',@b) AND Amount=100)
        THROW 51015,'La cartera explícita debe redistribuir también los licores del lote legado',1;
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialHistorical('20881101','20881201','20250101',1,N'[]')
        WHERE SourceDataset=@legacyDataset AND SourceRow=@legacyRow AND ColumnKey='BRAND:OTROS' AND Amount=100)
        THROW 51016,'Se alteró la atribución original del lote legado',1;
    DECLARE @simulation nvarchar(max)=CONCAT('[{"clientId":',@c1,',"sellerUserId":null}]');
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialHistorical('20881101','20881201','20250101',0,@simulation)
        WHERE SourceDataset=@legacyDataset AND SourceRow=@legacyRow AND ColumnKey='UNASSIGNED' AND Amount=100)
        THROW 51017,'Quitar el responsable no debe volver a asignar el código original',1;

    -- Marisol, Manuel and Ronald are simulated by @a, @b and @new.
    DECLARE @acrossYears varchar(80)=CONCAT(@dataset,'_YEARS'),@recordedName nvarchar(100)=(SELECT UserName FROM Users WHERE Id=@a);
    INSERT HistoricalSalesLines(SourceDataset,SourceRow,SourceYear,SourceMonth,FamilyCode,FamilyName,BrandGroup,CategoryGroup,
        ProductCode,ProductDescription,SellerCode,SellerDescription,GlobalSeller,ClientCode,ClientName,InvoiceNumber,
        Quantity,NetSales,AmountPEN,Margin,SaleAtLocal,ReasonCode,ReasonDescription,Uom,PackFactor,Boxes,Units,
        Cost,WarehouseCode,SourceStockBoxes,SourceStockUnits,SoldUnits,TimeEstimated)
    SELECT @acrossYears,v.RowId,YEAR(v.SaleDate),MONTH(v.SaleDate),'','','','LICORES','TEST','Prueba',
        @oldCode,@recordedName,'',c.Code,c.Name,CONCAT(@acrossYears,'-',v.RowId),1,v.Amount,v.Amount,0,v.SaleDate,'','','UN',1,0,1,0,'',0,0,1,1
    FROM (VALUES(1,@c1,CONVERT(date,'20250630'),80000),(2,@c1,CONVERT(date,'20260630'),120000),
        (3,@c1,CONVERT(date,'20270630'),25000),(4,@c3,CONVERT(date,'20260630'),4000),
        (5,@c2,CONVERT(date,'20260630'),7000)) v(RowId,ClientId,SaleDate,Amount)
    JOIN Clients c ON c.Id=v.ClientId;
    DECLARE @future bigint,@secondTransfer bigint,@unassign bigint;
    INSERT CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId) VALUES('20270101','Cambio futuro',@a);
    SET @future=SCOPE_IDENTITY();
    INSERT CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId) VALUES(@future,@c1,@a,@b),(@future,@c2,@b,@a);
    INSERT CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId) VALUES('20270701','Segundo cambio',@a);
    SET @secondTransfer=SCOPE_IDENTITY();
    UPDATE Users SET Active=1 WHERE Id=@new;
    INSERT CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId) VALUES(@secondTransfer,@c1,@b,@new);
    INSERT CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId) VALUES('20280101','Desasignación',@a);
    SET @unassign=SCOPE_IDENTITY();
    INSERT CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId) VALUES(@unassign,@c1,@new,NULL);
    DELETE FROM UserSellerCodes WHERE SellerCode=@oldCode AND UserId=@a;
    INSERT UserSellerCodes(UserId,SellerCode) VALUES(@new,@oldCode);
    UPDATE Clients SET Code=CONCAT('EDIT_',@suffix),Name='Prueba, datos actualizados',SellerCode=@newCode WHERE Id=@c1;
    INSERT SalesTrackingGroups(Name,GroupType,SellerUserId) VALUES(CONCAT('TEST_GROUP_',@suffix),'Seller',@new);
    INSERT SalesTrackingGroupCodes(GroupId,SellerCode,UpdatedByUserId,IsExplicit) VALUES(SCOPE_IDENTITY(),@oldCode,@a,1);
    -- An import after the code reassignment still joins the same client.
    INSERT HistoricalSalesLines(SourceDataset,SourceRow,SourceYear,SourceMonth,FamilyCode,FamilyName,BrandGroup,CategoryGroup,
        ProductCode,ProductDescription,SellerCode,SellerDescription,GlobalSeller,ClientCode,ClientName,InvoiceNumber,
        Quantity,NetSales,AmountPEN,Margin,SaleAtLocal,ReasonCode,ReasonDescription,Uom,PackFactor,Boxes,Units,
        Cost,WarehouseCode,SourceStockBoxes,SourceStockUnits,SoldUnits,TimeEstimated)
    SELECT @acrossYears,6,2026,7,'','','','LICORES','TEST','Nueva carga',@oldCode,@recordedName,'',CONCAT('T1_',@suffix),c.Name,
        CONCAT(@acrossYears,'-6'),1,1500,1500,0,'20260701','','','UN',1,0,1,0,'',0,0,1,1 FROM Clients c WHERE c.Id=@c1;

    SELECT d.Stage,YEAR(m.SaleAtLocal) SaleYear,m.SourceRow,m.Amount,m.ColumnKey
    INTO #acrossYears FROM (VALUES('Antes','20261231',0),('Manuel','20270101',0),('Ronald','20270701',0),
        ('Sin responsable','20280101',0),('Original','20280101',1)) d(Stage,ReferenceDate,Original)
    CROSS APPLY dbo.fn_CommercialMovements('20250101','20280101',CONVERT(date,d.ReferenceDate),d.Original) m
    WHERE m.SourceDataset=@acrossYears;
    IF EXISTS(SELECT 1 FROM #acrossYears GROUP BY Stage HAVING COUNT(*)<>6 OR SUM(Amount)<>237500)
       OR (SELECT COUNT(*) FROM #acrossYears)<>30
       OR EXISTS(SELECT 1 FROM #acrossYears GROUP BY Stage,SourceRow HAVING COUNT(*)<>1)
        THROW 51019,'Venta neta o unicidad diferente según la cartera',1;
    IF EXISTS(SELECT 1 FROM #acrossYears WHERE SourceRow IN (1,2,3,6) AND ColumnKey<>
        CASE Stage WHEN 'Antes' THEN CONCAT('USER:',@a) WHEN 'Manuel' THEN CONCAT('USER:',@b)
            WHEN 'Ronald' THEN CONCAT('USER:',@new) WHEN 'Original' THEN CONCAT('USER:',@a) ELSE 'UNASSIGNED' END)
        THROW 51020,'La atribución entre años o el vendedor original cambiaron incorrectamente',1;
    IF EXISTS(SELECT 1 FROM #acrossYears WHERE Stage='Manuel' AND SourceRow IN(4,5) AND ColumnKey<>CONCAT('USER:',@a))
        THROW 51021,'Una reasignación afectó a un cliente no seleccionado o no conservó el intercambio',1;

    DECLARE @product varchar(30)=CONCAT('LIC_',@suffix),@order int;
    INSERT Products(Code,Description,Brand) VALUES(@product,'Prueba de entrega','LICORES');
    INSERT Orders(Number,ClientId,SellerId,SellerCode,Status) VALUES(CONCAT('PED_',@suffix),@c1,@a,@oldCode,'Accepted');
    SET @order=SCOPE_IDENTITY();
    INSERT OrderItems(OrderId,ProductCode,Quantity,UnitPrice,UnitQuantity,QuantityUnits) VALUES(@order,@product,1,38,1,1);
    INSERT OrderFulfillmentEvents(OrderId,Status,ActorUserId,CreatedAt) VALUES(@order,'Delivered',@a,'2027-08-15T15:00:00');
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialMovements('20270801','20270901','20270701',0)
        WHERE SourceDataset='PEDIDOS' AND InvoiceNumber=CONCAT('PED_',@suffix) AND ColumnKey=CONCAT('USER:',@new) AND Amount=38)
       OR NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialMovements('20270801','20270901','20280101',0)
        WHERE SourceDataset='PEDIDOS' AND InvoiceNumber=CONCAT('PED_',@suffix) AND ColumnKey='UNASSIGNED')
       OR NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialMovements('20270801','20270901','20280101',1)
        WHERE SourceDataset='PEDIDOS' AND InvoiceNumber=CONCAT('PED_',@suffix) AND ColumnKey=CONCAT('USER:',@a))
        THROW 51022,'Los pedidos entregados no respetan la cartera o su vendedor original',1;
    UPDATE SalesTrackingGroupCodes SET GroupId=@officeGroup WHERE SellerCode=@oldCode;
    IF NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialMovements('20270801','20270901','20280101',1)
        WHERE SourceDataset='PEDIDOS' AND InvoiceNumber=CONCAT('PED_',@suffix) AND ColumnKey=CONCAT('USER:',@a))
       OR NOT EXISTS(SELECT 1 FROM dbo.fn_CommercialMovements('20270801','20270901','20270701',0)
        WHERE SourceDataset='PEDIDOS' AND InvoiceNumber=CONCAT('PED_',@suffix) AND ColumnKey='BRAND:OFICINA')
       OR EXISTS(SELECT 1 FROM dbo.fn_CommercialMovements('20250101','20280101','20280101',1)
        WHERE SourceDataset=@acrossYears AND ColumnKey<>CONCAT('USER:',@a))
        THROW 51023,'La reasignación del canal no debe cambiar el vendedor original',1;
    SELECT Stage,SaleYear,CASE ColumnKey WHEN CONCAT('USER:',@a) THEN 'Marisol' WHEN CONCAT('USER:',@b) THEN 'Manuel'
        WHEN CONCAT('USER:',@new) THEN 'Ronald' ELSE ColumnKey END Seller,SUM(Amount) Net
    FROM #acrossYears GROUP BY Stage,SaleYear,ColumnKey ORDER BY Stage,SaleYear,Seller;
    ROLLBACK;
    PRINT 'OK: conservation, commercial categories, transfers, as-of, reversals and immutable closing fixture.';
END TRY
BEGIN CATCH
    IF @@TRANCOUNT>0 ROLLBACK;
    THROW;
END CATCH;
