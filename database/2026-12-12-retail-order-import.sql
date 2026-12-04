SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.RetailImportFormats',N'U') IS NULL
CREATE TABLE dbo.RetailImportFormats(
 Id int IDENTITY PRIMARY KEY, Name nvarchar(120) NOT NULL, Retailer nvarchar(120) NOT NULL,
 DetectionPatternsJson nvarchar(max) NOT NULL CONSTRAINT DF_RIF_Detect DEFAULT N'[]',
 HeaderAliasesJson nvarchar(max) NOT NULL, ReadingRulesJson nvarchar(max) NOT NULL CONSTRAINT DF_RIF_Rules DEFAULT N'{}',
 PriceIncludesTax bit NOT NULL CONSTRAINT DF_RIF_Tax DEFAULT 1, Active bit NOT NULL CONSTRAINT DF_RIF_Active DEFAULT 1,
 CreatedBy int NULL REFERENCES dbo.Users(Id), CreatedAt datetime2 NOT NULL CONSTRAINT DF_RIF_Created DEFAULT sysutcdatetime(),
 UpdatedBy int NULL REFERENCES dbo.Users(Id), UpdatedAt datetime2 NOT NULL CONSTRAINT DF_RIF_Updated DEFAULT sysutcdatetime(),
 CONSTRAINT UQ_RetailImportFormats_Name UNIQUE(Name),
 CONSTRAINT CK_RetailImportFormats_Json CHECK(ISJSON(DetectionPatternsJson)=1 AND ISJSON(HeaderAliasesJson)=1 AND ISJSON(ReadingRulesJson)=1)
);

IF OBJECT_ID(N'dbo.RetailProductMappings',N'U') IS NULL
CREATE TABLE dbo.RetailProductMappings(
 Id int IDENTITY PRIMARY KEY, FormatId int NOT NULL REFERENCES dbo.RetailImportFormats(Id),
 ExternalCode nvarchar(100) NOT NULL CONSTRAINT DF_RPM_Code DEFAULT N'', Ean nvarchar(40) NOT NULL CONSTRAINT DF_RPM_Ean DEFAULT N'',
 Presentation nvarchar(100) NOT NULL CONSTRAINT DF_RPM_Pres DEFAULT N'', ProductCode varchar(30) NOT NULL REFERENCES dbo.Products(Code),
 Active bit NOT NULL CONSTRAINT DF_RPM_Active DEFAULT 1, ConfirmedBy int NULL REFERENCES dbo.Users(Id),
 CreatedAt datetime2 NOT NULL CONSTRAINT DF_RPM_Created DEFAULT sysutcdatetime(), UpdatedAt datetime2 NOT NULL CONSTRAINT DF_RPM_Updated DEFAULT sysutcdatetime()
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_RetailProductMappings_Key')
 CREATE UNIQUE INDEX UX_RetailProductMappings_Key ON dbo.RetailProductMappings(FormatId,ExternalCode,Ean,Presentation);

IF OBJECT_ID(N'dbo.RetailLocationMappings',N'U') IS NULL
CREATE TABLE dbo.RetailLocationMappings(
 Id int IDENTITY PRIMARY KEY, FormatId int NOT NULL REFERENCES dbo.RetailImportFormats(Id),
 ExternalClient nvarchar(160) NOT NULL CONSTRAINT DF_RLM_Client DEFAULT N'', ExternalDestinationCode nvarchar(100) NOT NULL CONSTRAINT DF_RLM_Code DEFAULT N'',
 ExternalDestinationName nvarchar(200) NOT NULL CONSTRAINT DF_RLM_Name DEFAULT N'', ClientId int NOT NULL REFERENCES dbo.Clients(Id),
 DeliveryAddress nvarchar(300) NOT NULL CONSTRAINT DF_RLM_Address DEFAULT N'', SellerCode varchar(30) NULL REFERENCES dbo.Sellers(Code),
 Active bit NOT NULL CONSTRAINT DF_RLM_Active DEFAULT 1, UpdatedBy int NULL REFERENCES dbo.Users(Id), UpdatedAt datetime2 NOT NULL CONSTRAINT DF_RLM_Updated DEFAULT sysutcdatetime()
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_RetailLocationMappings_Key')
 CREATE UNIQUE INDEX UX_RetailLocationMappings_Key ON dbo.RetailLocationMappings(FormatId,ExternalClient,ExternalDestinationCode,ExternalDestinationName);

IF OBJECT_ID(N'dbo.RetailImports',N'U') IS NULL
CREATE TABLE dbo.RetailImports(
 Id bigint IDENTITY PRIMARY KEY, FileName nvarchar(260) NOT NULL, ContentType nvarchar(120) NOT NULL,
 FileHash char(64) NOT NULL, FileContent varbinary(max) NOT NULL, Status varchar(20) NOT NULL,
 UploadedBy int NOT NULL REFERENCES dbo.Users(Id), CreatedAt datetime2 NOT NULL CONSTRAINT DF_RI_Created DEFAULT sysutcdatetime(),
 SummaryJson nvarchar(max) NOT NULL CONSTRAINT DF_RI_Summary DEFAULT N'{}', ErrorJson nvarchar(max) NOT NULL CONSTRAINT DF_RI_Error DEFAULT N'[]',
 CONSTRAINT CK_RetailImports_Status CHECK(Status IN('Detected','Partial','Blocked','Completed','Failed')),
 CONSTRAINT CK_RetailImports_Json CHECK(ISJSON(SummaryJson)=1 AND ISJSON(ErrorJson)=1)
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_RetailImports_CreatedAt')
 CREATE INDEX IX_RetailImports_CreatedAt ON dbo.RetailImports(CreatedAt DESC);

IF OBJECT_ID(N'dbo.RetailImportOrders',N'U') IS NULL
CREATE TABLE dbo.RetailImportOrders(
 Id bigint IDENTITY PRIMARY KEY, ImportId bigint NOT NULL REFERENCES dbo.RetailImports(Id), FormatId int NOT NULL REFERENCES dbo.RetailImportFormats(Id),
 SheetName nvarchar(128) NOT NULL, Retailer nvarchar(120) NOT NULL, ExternalOrderNumber nvarchar(100) NOT NULL,
 ExternalClient nvarchar(160) NOT NULL CONSTRAINT DF_RIO_Client DEFAULT N'', ExternalDestinationCode nvarchar(100) NOT NULL CONSTRAINT DF_RIO_DestCode DEFAULT N'',
 ExternalDestinationName nvarchar(200) NOT NULL CONSTRAINT DF_RIO_DestName DEFAULT N'', DeliveryAddress nvarchar(300) NOT NULL CONSTRAINT DF_RIO_Address DEFAULT N'',
 IssueDate date NULL, ReceptionStart date NULL, ReceptionEnd date NULL, Fingerprint char(64) NOT NULL,
 Status varchar(20) NOT NULL, PreviousOrderId bigint NULL, DraftId bigint NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_RIO_Created DEFAULT sysutcdatetime(),
 CONSTRAINT CK_RetailImportOrders_Status CHECK(Status IN('Ready','Blocked','Duplicate','Changed','DraftCreated','Discarded'))
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_RetailImportOrders_Key')
 CREATE INDEX IX_RetailImportOrders_Key ON dbo.RetailImportOrders(FormatId,ExternalOrderNumber,ExternalClient,ExternalDestinationCode);

IF OBJECT_ID(N'dbo.RetailImportLines',N'U') IS NULL
CREATE TABLE dbo.RetailImportLines(
 Id bigint IDENTITY PRIMARY KEY, ImportOrderId bigint NOT NULL REFERENCES dbo.RetailImportOrders(Id) ON DELETE CASCADE,
 RowNumber int NOT NULL, ExternalCode nvarchar(100) NOT NULL CONSTRAINT DF_RIL_Code DEFAULT N'', Ean nvarchar(40) NOT NULL CONSTRAINT DF_RIL_Ean DEFAULT N'',
 Description nvarchar(300) NOT NULL, Quantity decimal(18,4) NOT NULL, UnitOfMeasure nvarchar(40) NOT NULL CONSTRAINT DF_RIL_Uom DEFAULT N'',
 Presentation nvarchar(100) NOT NULL CONSTRAINT DF_RIL_Pres DEFAULT N'', Pack decimal(18,4) NULL, UnitPrice decimal(18,4) NULL,
 PriceIncludesTax bit NOT NULL, ProductCode varchar(30) NULL REFERENCES dbo.Products(Code), MatchMethod varchar(30) NULL,
 MatchStatus varchar(20) NOT NULL, Observations nvarchar(500) NOT NULL CONSTRAINT DF_RIL_Obs DEFAULT N'', StockAvailableUnits decimal(18,4) NULL,
 CONSTRAINT CK_RetailImportLines_Status CHECK(MatchStatus IN('Matched','Pending','Ambiguous','Invalid'))
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_RetailImportLines_Order')
 CREATE INDEX IX_RetailImportLines_Order ON dbo.RetailImportLines(ImportOrderId);

IF OBJECT_ID(N'dbo.RetailOrderDrafts',N'U') IS NULL
CREATE TABLE dbo.RetailOrderDrafts(
 Id bigint IDENTITY PRIMARY KEY, ImportOrderId bigint NOT NULL UNIQUE REFERENCES dbo.RetailImportOrders(Id), ClientId int NOT NULL REFERENCES dbo.Clients(Id),
 SellerCode varchar(30) NOT NULL REFERENCES dbo.Sellers(Code), DeliveryAddress nvarchar(300) NOT NULL,
 Status varchar(20) NOT NULL CONSTRAINT DF_ROD_Status DEFAULT 'Open', CreatedBy int NOT NULL REFERENCES dbo.Users(Id),
 CreatedAt datetime2 NOT NULL CONSTRAINT DF_ROD_Created DEFAULT sysutcdatetime(), ConvertedOrderId int NULL REFERENCES dbo.Orders(Id), ConvertedAt datetime2 NULL,
 CONSTRAINT CK_RetailOrderDrafts_Status CHECK(Status IN('Open','Converted','Discarded'))
);

IF NOT EXISTS(SELECT 1 FROM dbo.RetailImportFormats WHERE Name=N'Sodimac · detalle de distribución')
INSERT dbo.RetailImportFormats(Name,Retailer,DetectionPatternsJson,HeaderAliasesJson,ReadingRulesJson,PriceIncludesTax,Active)
VALUES(N'Sodimac · detalle de distribución',N'SODIMAC',
 N'["Número OC","ID lugar de entrega","Unidades compradas","Cantidad de empaque"]',
 N'{"orderNumber":["Número OC"],"externalCode":["SKU"],"ean":["UPC"],"description":["Modelo"],"quantity":["Unidades compradas"],"presentation":["Cantidad de empaque"],"uom":["Unidad de medida"],"client":["Razón social"],"destinationCode":["ID lugar de entrega","Id de local"],"destinationName":["Descripción lugar de entrega","Local"],"deliveryAddress":["Dirección de entrega"],"issueDate":["Fecha de emisión"],"receptionStart":["Fecha inicio recepción"],"receptionEnd":["Fecha fin recepción"]}',
 N'{"scanHeaderRows":50,"groupBy":["orderNumber","client","destinationCode"],"ignoreLabels":["subtotal","total"]}',1,1);

IF NOT EXISTS(SELECT 1 FROM dbo.RetailImportFormats WHERE Name=N'Retail · OC por fila')
INSERT dbo.RetailImportFormats(Name,Retailer,DetectionPatternsJson,HeaderAliasesJson,ReadingRulesJson,PriceIncludesTax,Active)
VALUES(N'Retail · OC por fila',N'RETAIL',N'["N° O/C","TIPO OC","DESCRIPCION_PRODUCTO","UND SOLICITADAS"]',
 N'{"orderNumber":["N° O/C","Nro OC","Número OC"],"externalCode":["COD","COD PROVEEDOR"],"ean":["EAN","EAN13"],"description":["DESCRIPCION_PRODUCTO","DESCRIPCIÓN PRODUCTO"],"quantity":["UND SOLICITADAS","UNIDADES SOLICITADAS"],"price":["PRECIO FINAL C/IMP","PRECIO C/IGV"]}',
 N'{"scanHeaderRows":30,"groupBy":["orderNumber"],"taxRate":0.18}',1,1);

IF NOT EXISTS(SELECT 1 FROM dbo.RetailImportFormats WHERE Name=N'Retail · bloques UPC/SKU')
INSERT dbo.RetailImportFormats(Name,Retailer,DetectionPatternsJson,HeaderAliasesJson,ReadingRulesJson,PriceIncludesTax,Active)
VALUES(N'Retail · bloques UPC/SKU',N'RETAIL',N'["UPC","SKU","Costo","und c/igv","total c/igv"]',N'{}',
 N'{"scanHeaderRows":80,"orderNumberHeaderColumn":4,"orderNumberRegex":"(\\d{6,})","fixedColumns":{"ean":1,"externalCode":2,"description":4,"quantity":5,"price":7},"taxRate":0.18}',1,1);

IF NOT EXISTS(SELECT 1 FROM dbo.RetailImportFormats WHERE Name=N'Wong · OC por local')
INSERT dbo.RetailImportFormats(Name,Retailer,DetectionPatternsJson,HeaderAliasesJson,ReadingRulesJson,PriceIncludesTax,Active)
VALUES(N'Wong · OC por local',N'WONG',N'["Nombre Local Entrega","Cód. Cencosud","EAN13","Empaqu Pedidos","Precio Costo Empaque"]',N'{}',
 N'{"scanHeaderRows":40,"orderNumberHeaderColumn":6,"orderMarkerColumn":6,"orderNumberRegex":"(\\d{6,})","orderMarkerRegex":"(?:O/?C)\\s*(\\d{6,})","fixedColumns":{"destinationName":1,"externalCode":2,"ean":4,"description":6,"quantity":7,"price":9},"taxRate":0.18}',1,1);

COMMIT;
