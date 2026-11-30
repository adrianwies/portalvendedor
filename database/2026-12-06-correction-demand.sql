SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH(N'dbo.OrderCorrectionRequests',N'ReasonType') IS NULL
    ALTER TABLE dbo.OrderCorrectionRequests ADD ReasonType varchar(30) NOT NULL CONSTRAINT DF_OrderCorrectionRequests_ReasonType DEFAULT('Other');
IF COL_LENGTH(N'dbo.UnmetDemand',N'Pack') IS NULL
BEGIN
    ALTER TABLE dbo.UnmetDemand ADD Pack int NULL;
    EXEC(N'UPDATE d SET Pack=ISNULL(NULLIF(i.Pack,0),ISNULL(NULLIF(p.Pack,0),1)) FROM dbo.UnmetDemand d LEFT JOIN dbo.OrderItems i ON i.OrderId=d.OrderId AND i.ProductCode=d.ProductCode LEFT JOIN dbo.Products p ON p.Code=d.ProductCode WHERE d.Pack IS NULL;');
    EXEC(N'UPDATE dbo.UnmetDemand SET Pack=1 WHERE Pack IS NULL OR Pack<1;');
    EXEC(N'ALTER TABLE dbo.UnmetDemand ALTER COLUMN Pack int NOT NULL;');
    EXEC(N'ALTER TABLE dbo.UnmetDemand ADD CONSTRAINT DF_UnmetDemand_Pack DEFAULT(1) FOR Pack;');
END;
COMMIT;
