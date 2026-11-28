SET XACT_ABORT ON;
SET NOCOUNT ON;

IF COL_LENGTH(N'dbo.OrderItems',N'BoxQuantity') IS NULL
    ALTER TABLE dbo.OrderItems ADD BoxQuantity decimal(18,3) NULL;
IF COL_LENGTH(N'dbo.OrderItems',N'UnitQuantity') IS NULL
    ALTER TABLE dbo.OrderItems ADD UnitQuantity decimal(18,3) NULL;

EXEC(N'UPDATE dbo.OrderItems
SET BoxQuantity=CASE WHEN SaleType=''Caja'' THEN Quantity ELSE 0 END,
    UnitQuantity=CASE WHEN SaleType=''Caja'' THEN 0 ELSE Quantity END
WHERE BoxQuantity IS NULL OR UnitQuantity IS NULL;');

IF EXISTS(SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.OrderItems') AND name=N'BoxQuantity' AND is_nullable=1)
    EXEC(N'ALTER TABLE dbo.OrderItems ALTER COLUMN BoxQuantity decimal(18,3) NOT NULL;');
IF EXISTS(SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.OrderItems') AND name=N'UnitQuantity' AND is_nullable=1)
    EXEC(N'ALTER TABLE dbo.OrderItems ALTER COLUMN UnitQuantity decimal(18,3) NOT NULL;');

IF NOT EXISTS(SELECT 1 FROM sys.default_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.OrderItems') AND name=N'DF_OrderItems_BoxQuantity')
    EXEC(N'ALTER TABLE dbo.OrderItems ADD CONSTRAINT DF_OrderItems_BoxQuantity DEFAULT(0) FOR BoxQuantity;');
IF NOT EXISTS(SELECT 1 FROM sys.default_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.OrderItems') AND name=N'DF_OrderItems_UnitQuantity')
    EXEC(N'ALTER TABLE dbo.OrderItems ADD CONSTRAINT DF_OrderItems_UnitQuantity DEFAULT(0) FOR UnitQuantity;');
IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.OrderItems') AND name=N'CK_OrderItems_MixedQuantities')
    EXEC(N'ALTER TABLE dbo.OrderItems ADD CONSTRAINT CK_OrderItems_MixedQuantities CHECK(BoxQuantity>=0 AND UnitQuantity>=0 AND BoxQuantity=FLOOR(BoxQuantity) AND UnitQuantity=FLOOR(UnitQuantity) AND BoxQuantity+UnitQuantity>0);');
