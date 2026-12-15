SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
IF DB_NAME()<>'APLICACION_CONTA_DESARROLLO' THROW 51000,'Solo base local de desarrollo',1;
DECLARE @cleanup bit=$(Cleanup);
DECLARE @prefix varchar(20)='QA-CARTERA-1512-';
BEGIN TRAN;
IF @cleanup=1
BEGIN
    DELETE FROM HistoricalSalesLines WHERE SourceDataset='QA_CARTERA_1512';
    DECLARE @operations table(Id bigint PRIMARY KEY);
    INSERT @operations SELECT DISTINCT d.OperationId FROM CommercialPortfolioChanges d JOIN Clients c ON c.Id=d.ClientId
        WHERE c.Code LIKE @prefix+'%';
    IF EXISTS(SELECT 1 FROM CommercialPortfolioChanges d JOIN @operations o ON o.Id=d.OperationId JOIN Clients c ON c.Id=d.ClientId
              WHERE c.Code NOT LIKE @prefix+'%')
        THROW 51000,'Se detectó una operación con clientes ajenos a la prueba',1;
    DELETE d FROM CommercialPortfolioChanges d JOIN @operations o ON o.Id=d.OperationId;
    DELETE o FROM CommercialPortfolioOperations o JOIN @operations q ON q.Id=o.Id WHERE o.ReversesId IS NOT NULL;
    DELETE o FROM CommercialPortfolioOperations o JOIN @operations q ON q.Id=o.Id;
    DELETE a FROM CommercialAssociationAudit a JOIN Users u ON a.SubjectKey=CONVERT(varchar(30),u.Id)
        WHERE a.AssociationType='SellerAccountStatus' AND u.UserName IN('qa-cartera-1512-a','qa-cartera-1512-b','qa-cartera-1512-c');
    DELETE p FROM CommercialPortfolioPermissions p JOIN Users u ON u.Id=p.UserId
        WHERE u.UserName IN('qa-cartera-1512-a','qa-cartera-1512-b','qa-cartera-1512-c');
    DELETE FROM Clients WHERE Code LIKE @prefix+'%';
    DELETE FROM Users WHERE UserName IN('qa-cartera-1512-a','qa-cartera-1512-b','qa-cartera-1512-c');
END
ELSE
BEGIN
    IF EXISTS(SELECT 1 FROM Clients WHERE Code LIKE @prefix+'%') THROW 51000,'Retira primero los datos previos de prueba',1;
    INSERT Users(UserName,PasswordHash,Role) VALUES
        ('qa-cartera-1512-a','qa-invalid-hash','Seller'),('qa-cartera-1512-b','qa-invalid-hash','Seller'),('qa-cartera-1512-c','qa-invalid-hash','Seller');
    INSERT Clients(Code,Name,Ruc) VALUES
        (CONCAT(@prefix,'1'),'Cliente de prueba uno','20999151201'),
        (CONCAT(@prefix,'2'),'Cliente de prueba dos','20999151202'),
        (CONCAT(@prefix,'3'),'Cliente de prueba tres','20999151203');
    INSERT HistoricalSalesLines(SourceDataset,SourceRow,SourceYear,SourceMonth,FamilyCode,FamilyName,BrandGroup,CategoryGroup,
        ProductCode,ProductDescription,SellerCode,SellerDescription,GlobalSeller,ClientCode,ClientName,InvoiceNumber,
        Quantity,NetSales,AmountPEN,Margin,SaleAtLocal,ReasonCode,ReasonDescription,Uom,PackFactor,Boxes,Units,
        Cost,WarehouseCode,SourceStockBoxes,SourceStockUnits,SoldUnits,TimeEstimated)
    SELECT 'QA_CARTERA_1512',v.n,2026,11,'','','','LICORES','QA','Producto de prueba','QA','Vendedor de prueba','',
        c.Code,c.Name,CONCAT('QA-CARTERA-1512-',v.n),1,v.vn,v.vn,0,'2026-11-15T12:00:00','','','UN',1,0,1,0,'',0,0,1,1
    FROM (VALUES(1,1000),(2,250),(3,600)) v(n,vn) JOIN Clients c ON c.Code=CONCAT(@prefix,v.n);
    INSERT Clients(Code,Name,Ruc)
    SELECT CONCAT(@prefix,'PERF-',value),CONCAT('Cliente de rendimiento ',value),CONVERT(varchar(11),20999160000+value)
    FROM GENERATE_SERIES(1,610);
END
COMMIT;
