SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.Products','Brand') IS NULL ALTER TABLE dbo.Products ADD Brand nvarchar(100) NOT NULL CONSTRAINT DF_Products_Brand DEFAULT('');
IF COL_LENGTH('dbo.Products','Family') IS NULL ALTER TABLE dbo.Products ADD Family nvarchar(100) NOT NULL CONSTRAINT DF_Products_Family DEFAULT('');
IF OBJECT_ID(N'dbo.UnmetDemand',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.UnmetDemand(
  Id bigint IDENTITY CONSTRAINT PK_UnmetDemand PRIMARY KEY, OrderId int NULL CONSTRAINT FK_UnmetDemand_Orders REFERENCES dbo.Orders(Id),
  ProductCode varchar(30) NOT NULL, ProductDescription nvarchar(250) NOT NULL, Brand nvarchar(100) NOT NULL CONSTRAINT DF_UnmetDemand_Brand DEFAULT(''), Family nvarchar(100) NOT NULL CONSTRAINT DF_UnmetDemand_Family DEFAULT(''),
  RequestedQuantity decimal(18,3) NOT NULL, IssuedQuantity decimal(18,3) NOT NULL, UnmetQuantity decimal(18,3) NOT NULL, AvailableStock decimal(18,3) NOT NULL,
  ClientId int NOT NULL, ClientCode varchar(30) NOT NULL, ClientName nvarchar(180) NOT NULL, SellerId int NOT NULL, SellerCode varchar(30) NOT NULL, SellerName nvarchar(180) NOT NULL,
  CreatedAt datetime2(0) NOT NULL CONSTRAINT DF_UnmetDemand_CreatedAt DEFAULT SYSUTCDATETIME(), Reason nvarchar(100) NOT NULL, UnitPrice decimal(18,2) NOT NULL, EstimatedAmount decimal(18,2) NOT NULL,
  Status varchar(15) NOT NULL CONSTRAINT DF_UnmetDemand_Status DEFAULT('Active'),
  CONSTRAINT CK_UnmetDemand_Quantities CHECK(RequestedQuantity>0 AND IssuedQuantity>=0 AND UnmetQuantity=RequestedQuantity-IssuedQuantity AND UnmetQuantity>0),
  CONSTRAINT CK_UnmetDemand_Status CHECK(Status IN('Active','Reversed'))
 );
 CREATE INDEX IX_UnmetDemand_Created_Product ON dbo.UnmetDemand(CreatedAt,ProductCode) INCLUDE(UnmetQuantity,EstimatedAmount,Status);
END;
COMMIT;
GO
CREATE OR ALTER TRIGGER dbo.TR_Orders_UnmetDemandTrace ON dbo.Orders AFTER UPDATE AS
BEGIN
 SET NOCOUNT ON;
 UPDATE d SET Status=CASE WHEN i.Status='Annulled' THEN 'Reversed' ELSE 'Active' END
 FROM dbo.UnmetDemand d JOIN inserted i ON i.Id=d.OrderId JOIN deleted old ON old.Id=i.Id
 WHERE i.Status<>old.Status AND (i.Status='Annulled' OR old.Status='Annulled');
END;
GO
