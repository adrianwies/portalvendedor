SET NOCOUNT ON;
SET XACT_ABORT ON;

IF OBJECT_ID(N'dbo.OrderDeliveryEvidence',N'U') IS NULL
BEGIN
    CREATE TABLE dbo.OrderDeliveryEvidence
    (
        Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_OrderDeliveryEvidence PRIMARY KEY,
        OrderId int NOT NULL,
        FileName nvarchar(255) NOT NULL,
        ContentType varchar(40) NOT NULL,
        FileLength bigint NOT NULL,
        FileHash char(64) NOT NULL,
        ImageData varbinary(max) NOT NULL,
        UploadedByUserId int NOT NULL,
        CreatedAt datetime2(0) NOT NULL CONSTRAINT DF_OrderDeliveryEvidence_CreatedAt DEFAULT sysutcdatetime(),
        CONSTRAINT FK_OrderDeliveryEvidence_Order FOREIGN KEY(OrderId) REFERENCES dbo.Orders(Id),
        CONSTRAINT FK_OrderDeliveryEvidence_User FOREIGN KEY(UploadedByUserId) REFERENCES dbo.Users(Id),
        CONSTRAINT CK_OrderDeliveryEvidence_ContentType CHECK(ContentType IN('image/jpeg','image/png','image/webp')),
        CONSTRAINT CK_OrderDeliveryEvidence_FileLength CHECK(FileLength>0 AND FileLength<=10485760)
    );
END;

IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.OrderDeliveryEvidence') AND name=N'UX_OrderDeliveryEvidence_Order')
    EXEC(N'CREATE UNIQUE INDEX UX_OrderDeliveryEvidence_Order ON dbo.OrderDeliveryEvidence(OrderId);');

IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.OrderDeliveryEvidence') AND name=N'UX_OrderDeliveryEvidence_Hash')
    EXEC(N'CREATE UNIQUE INDEX UX_OrderDeliveryEvidence_Hash ON dbo.OrderDeliveryEvidence(FileHash);');

IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.OrderDeliveryEvidence') AND name=N'IX_OrderDeliveryEvidence_CreatedAt')
    EXEC(N'CREATE INDEX IX_OrderDeliveryEvidence_CreatedAt ON dbo.OrderDeliveryEvidence(CreatedAt DESC) INCLUDE(OrderId,UploadedByUserId,FileName,ContentType,FileLength);');
