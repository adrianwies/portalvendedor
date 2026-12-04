SET XACT_ABORT ON;
BEGIN TRAN;

IF EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RetailProductMappings') AND name=N'UX_RetailProductMappings_Key')
    DROP INDEX UX_RetailProductMappings_Key ON dbo.RetailProductMappings;

IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.RetailProductMappings') AND name=N'UX_RetailProductMappings_ProductKey')
    CREATE UNIQUE INDEX UX_RetailProductMappings_ProductKey
    ON dbo.RetailProductMappings(FormatId,ExternalCode,Ean,Presentation,ProductCode);

IF OBJECT_ID(N'dbo.RetailImportLineAllocations',N'U') IS NULL
BEGIN
    CREATE TABLE dbo.RetailImportLineAllocations(
        Id bigint IDENTITY CONSTRAINT PK_RetailImportLineAllocations PRIMARY KEY,
        ImportLineId bigint NOT NULL CONSTRAINT FK_RetailImportLineAllocations_Line REFERENCES dbo.RetailImportLines(Id) ON DELETE CASCADE,
        ProductCode varchar(30) NOT NULL CONSTRAINT FK_RetailImportLineAllocations_Product REFERENCES dbo.Products(Code),
        QuantityUnits decimal(18,3) NOT NULL,
        StockSnapshotUnits decimal(18,3) NOT NULL,
        CreatedBy int NOT NULL CONSTRAINT FK_RetailImportLineAllocations_User REFERENCES dbo.Users(Id),
        CreatedAt datetime2 NOT NULL CONSTRAINT DF_RetailImportLineAllocations_Created DEFAULT SYSUTCDATETIME(),
        UpdatedAt datetime2 NOT NULL CONSTRAINT DF_RetailImportLineAllocations_Updated DEFAULT SYSUTCDATETIME(),
        CONSTRAINT CK_RetailImportLineAllocations_Quantity CHECK(QuantityUnits>=0),
        CONSTRAINT UX_RetailImportLineAllocations_LineProduct UNIQUE(ImportLineId,ProductCode)
    );
    CREATE INDEX IX_RetailImportLineAllocations_Product ON dbo.RetailImportLineAllocations(ProductCode,ImportLineId);
END;

-- Conserva como asignación inicial las equivalencias únicas ya resueltas.
INSERT dbo.RetailImportLineAllocations(ImportLineId,ProductCode,QuantityUnits,StockSnapshotUnits,CreatedBy)
SELECT l.Id,l.ProductCode,CASE WHEN l.Quantity<ISNULL(p.StockUnits,0) THEN l.Quantity ELSE ISNULL(p.StockUnits,0) END,ISNULL(p.StockUnits,0),i.UploadedBy
FROM dbo.RetailImportLines l
JOIN dbo.RetailImportOrders o ON o.Id=l.ImportOrderId
JOIN dbo.RetailImports i ON i.Id=o.ImportId
JOIN dbo.Products p ON p.Code=l.ProductCode
WHERE l.ProductCode IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM dbo.RetailImportLineAllocations a WHERE a.ImportLineId=l.Id);

COMMIT;
