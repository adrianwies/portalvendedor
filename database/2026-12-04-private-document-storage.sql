SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.OrderInvoices',N'U') IS NULL THROW 51000,'Falta dbo.OrderInvoices.',1;
    IF OBJECT_ID(N'dbo.OrderDeliveryEvidence',N'U') IS NULL THROW 51001,'Falta dbo.OrderDeliveryEvidence.',1;
    IF COL_LENGTH(N'dbo.OrderInvoices',N'PdfData') IS NULL THROW 51002,'Falta dbo.OrderInvoices.PdfData.',1;
    IF COL_LENGTH(N'dbo.OrderDeliveryEvidence',N'ImageData') IS NULL THROW 51003,'Falta dbo.OrderDeliveryEvidence.ImageData.',1;

    /* SQL dinámico evita compilar StoragePath antes de crear la columna. */
    IF COL_LENGTH(N'dbo.OrderInvoices',N'StoragePath') IS NULL
        EXEC(N'ALTER TABLE dbo.OrderInvoices ADD StoragePath nvarchar(500) NULL;');
    IF COL_LENGTH(N'dbo.OrderDeliveryEvidence',N'StoragePath') IS NULL
        EXEC(N'ALTER TABLE dbo.OrderDeliveryEvidence ADD StoragePath nvarchar(500) NULL;');

    IF EXISTS(SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.OrderInvoices') AND name=N'PdfData' AND is_nullable=0)
        ALTER TABLE dbo.OrderInvoices ALTER COLUMN PdfData varbinary(max) NULL;
    IF EXISTS(SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.OrderDeliveryEvidence') AND name=N'ImageData' AND is_nullable=0)
        ALTER TABLE dbo.OrderDeliveryEvidence ALTER COLUMN ImageData varbinary(max) NULL;

    IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.OrderInvoices') AND name=N'CK_OrderInvoices_DocumentSource')
        EXEC(N'ALTER TABLE dbo.OrderInvoices WITH CHECK ADD CONSTRAINT CK_OrderInvoices_DocumentSource CHECK(PdfData IS NOT NULL OR StoragePath IS NOT NULL);');
    ELSE
        ALTER TABLE dbo.OrderInvoices WITH CHECK CHECK CONSTRAINT CK_OrderInvoices_DocumentSource;

    IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.OrderDeliveryEvidence') AND name=N'CK_OrderDeliveryEvidence_DocumentSource')
        EXEC(N'ALTER TABLE dbo.OrderDeliveryEvidence WITH CHECK ADD CONSTRAINT CK_OrderDeliveryEvidence_DocumentSource CHECK(ImageData IS NOT NULL OR StoragePath IS NOT NULL);');
    ELSE
        ALTER TABLE dbo.OrderDeliveryEvidence WITH CHECK CHECK CONSTRAINT CK_OrderDeliveryEvidence_DocumentSource;

    IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.OrderInvoices') AND name=N'UX_OrderInvoices_StoragePath')
        EXEC(N'CREATE UNIQUE INDEX UX_OrderInvoices_StoragePath ON dbo.OrderInvoices(StoragePath) WHERE StoragePath IS NOT NULL;');
    IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.OrderDeliveryEvidence') AND name=N'UX_OrderDeliveryEvidence_StoragePath')
        EXEC(N'CREATE UNIQUE INDEX UX_OrderDeliveryEvidence_StoragePath ON dbo.OrderDeliveryEvidence(StoragePath) WHERE StoragePath IS NOT NULL;');

    /* Endpoint conserva sus 1000 caracteres; el índice usa una clave SHA-256 de 32 bytes. */
    IF OBJECT_ID(N'dbo.PushDevices',N'U') IS NOT NULL AND COL_LENGTH(N'dbo.PushDevices',N'Endpoint') IS NOT NULL
    BEGIN
        IF COL_LENGTH(N'dbo.PushDevices',N'EndpointHash') IS NULL
            EXEC(N'ALTER TABLE dbo.PushDevices ADD EndpointHash AS CONVERT(binary(32),HASHBYTES(''SHA2_256'',CONVERT(varbinary(max),Endpoint))) PERSISTED;');

        IF EXISTS(SELECT 1 FROM sys.key_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PushDevices') AND name=N'UQ_PushDevices_Endpoint')
            ALTER TABLE dbo.PushDevices DROP CONSTRAINT UQ_PushDevices_Endpoint;
        ELSE IF EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PushDevices') AND name=N'UQ_PushDevices_Endpoint')
            DROP INDEX UQ_PushDevices_Endpoint ON dbo.PushDevices;
        IF EXISTS(SELECT 1 FROM sys.key_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.PushDevices') AND name=N'UX_PushDevices_Endpoint')
            ALTER TABLE dbo.PushDevices DROP CONSTRAINT UX_PushDevices_Endpoint;
        ELSE IF EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PushDevices') AND name=N'UX_PushDevices_Endpoint')
            DROP INDEX UX_PushDevices_Endpoint ON dbo.PushDevices;

        /* EndpointHash también puede haberse creado en esta ejecución: no se referencia estáticamente en este lote. */
        EXEC(N'IF EXISTS(SELECT EndpointHash FROM dbo.PushDevices GROUP BY EndpointHash HAVING COUNT(DISTINCT Endpoint)>1)
                   THROW 51004,''Se detectó una colisión de hash entre endpoints distintos.'',1;');

        IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PushDevices') AND name=N'UQ_PushDevices_EndpointHash')
            EXEC(N'CREATE UNIQUE INDEX UQ_PushDevices_EndpointHash ON dbo.PushDevices(EndpointHash);');
    END;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
