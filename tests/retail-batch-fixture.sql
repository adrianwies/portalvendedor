-- sqlcmd -b -I -v Cleanup=0 Stock=10 -i tests/retail-batch-fixture.sql
-- Use Stock=19 for the all-sufficient scenario, then Cleanup=1 Stock=0.
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
IF DB_NAME() <> N'APLICACION_CONTA_DESARROLLO' THROW 51000,'Local development database required',1;
DECLARE @cleanup bit=$(Cleanup), @stock int=$(Stock);
DECLARE @code varchar(30)='QALOTE1512', @file nvarchar(260)='QA-Retail-Lote-1512.xlsx';
DECLARE @client int=(SELECT Id FROM Clients WHERE Code=@code AND Ruc='20999121512');
DECLARE @import bigint=(SELECT Id FROM RetailImports WHERE FileName=@file);
BEGIN TRAN;
IF @cleanup=1
BEGIN
    DECLARE @orders table(Id int PRIMARY KEY);
    INSERT @orders SELECT d.ConvertedOrderId FROM RetailOrderDrafts d JOIN RetailImportOrders o ON o.Id=d.ImportOrderId
        WHERE o.ImportId=@import AND d.ClientId=@client AND d.ConvertedOrderId IS NOT NULL;
    DELETE n FROM Notifications n JOIN @orders ids ON n.DeduplicationKey=CONCAT('order:',ids.Id,':created');
    DELETE FROM UnmetDemand WHERE ClientId=@client AND ProductCode=@code;
    DELETE d FROM RetailOrderDrafts d JOIN RetailImportOrders o ON o.Id=d.ImportOrderId WHERE o.ImportId=@import AND d.ClientId=@client;
    DELETE items FROM OrderItems items JOIN @orders ids ON ids.Id=items.OrderId;
    DELETE o FROM Orders o JOIN @orders ids ON ids.Id=o.Id WHERE o.ClientId=@client;
    DELETE FROM RetailImportOrders WHERE ImportId=@import;
    DELETE FROM RetailImports WHERE Id=@import;
    DELETE FROM Clients WHERE Id=@client;
    DELETE FROM Products WHERE Code=@code AND Description='Producto temporal lote Retail';
    DELETE FROM Sellers WHERE Code=@code AND Name='Prueba aislada lote Retail';
END
ELSE
BEGIN
    IF @import IS NOT NULL THROW 51000,'Retire el lote de prueba anterior',1;
    DECLARE @uid int=(SELECT TOP 1 Id FROM Users WHERE Role='Admin' AND Active=1 ORDER BY Id);
    DECLARE @format int=(SELECT TOP 1 Id FROM RetailImportFormats WHERE Active=1 ORDER BY Id);
    DECLARE @data table(n int PRIMARY KEY,units int);
    INSERT @data VALUES(1,6),(2,6),(3,6),(4,1);
    INSERT Sellers(Code,Name) VALUES(@code,'Prueba aislada lote Retail');
    INSERT Clients(Code,Name,Ruc,SellerCode) VALUES(@code,'Cliente temporal lote Retail','20999121512',@code);
    SET @client=SCOPE_IDENTITY();
    INSERT Products(Code,Description,Pack,Stock,StockUnits,TotalStock,UnitPrice)
        VALUES(@code,'Producto temporal lote Retail',1,@stock,@stock,@stock,4);
    INSERT RetailImports(FileName,ContentType,FileHash,FileContent,Status,UploadedBy)
        VALUES(@file,'test',REPLICATE('0',64),0x00,'Detected',@uid);
    SET @import=SCOPE_IDENTITY();
    INSERT RetailImportOrders(ImportId,FormatId,SheetName,Retailer,ExternalOrderNumber,ExternalClient,ExternalDestinationCode,ExternalDestinationName,DeliveryAddress,Fingerprint,Status)
        SELECT @import,@format,'QA','QA',CONCAT('QA-LOTE-00',n),'QA',CONCAT('QA',n),CONCAT('Destino ',n),CONCAT('Destino ',n),REPLICATE('0',64),'DraftCreated' FROM @data;
    INSERT RetailImportLines(ImportOrderId,RowNumber,ExternalCode,Description,Quantity,UnitPrice,PriceIncludesTax,ProductCode,MatchStatus)
        SELECT o.Id,1,'QA','Producto temporal',d.units,4,0,@code,'Matched'
        FROM RetailImportOrders o JOIN @data d ON o.ExternalOrderNumber=CONCAT('QA-LOTE-00',d.n) WHERE ImportId=@import;
    INSERT RetailImportLineAllocations(ImportLineId,ProductCode,QuantityUnits,StockSnapshotUnits,CreatedBy)
        SELECT l.Id,@code,l.Quantity,@stock,@uid FROM RetailImportLines l JOIN RetailImportOrders o ON o.Id=l.ImportOrderId WHERE o.ImportId=@import;
    INSERT RetailOrderDrafts(ImportOrderId,ClientId,SellerCode,DeliveryAddress,CreatedBy)
        SELECT Id,@client,@code,DeliveryAddress,@uid FROM RetailImportOrders WHERE ImportId=@import;
    UPDATE o SET DraftId=d.Id FROM RetailImportOrders o JOIN RetailOrderDrafts d ON d.ImportOrderId=o.Id WHERE o.ImportId=@import;
END
COMMIT;
