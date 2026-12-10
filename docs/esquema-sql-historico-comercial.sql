-- Airy: referencia DDL del esquema comercial de desarrollo.
-- Solo definiciones. Revisar en una base vacía y aislada; no ejecutar sobre Airy instalado.
-- Configurar la intercalación y compatibilidad indicadas al final antes de crear objetos.

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
GO

CREATE TABLE [dbo].[Clients] (
    [Id] int IDENTITY(1,1) NOT NULL,
    [Code] varchar(30) NOT NULL,
    [Name] nvarchar(180) NOT NULL,
    [Ruc] varchar(20) NOT NULL,
    [FiscalAddress] nvarchar(250) NOT NULL CONSTRAINT [DF_Clients_FiscalAddress] DEFAULT (N''),
    [DeliveryAddress] nvarchar(250) NOT NULL CONSTRAINT [DF_Clients_DeliveryAddress] DEFAULT (N''),
    [PaymentTerms] nvarchar(100) NOT NULL CONSTRAINT [DF_Clients_PaymentTerms] DEFAULT (N''),
    [SellerCode] varchar(30) NULL
);
CREATE TABLE [dbo].[CommercialClassificationRules] (
    [Id] int IDENTITY(1,1) NOT NULL,
    [SourceCategory] nvarchar(100) NOT NULL,
    [SellerCode] varchar(30) NOT NULL,
    [TargetCategory] varchar(20) NULL,
    [Reason] nvarchar(500) NOT NULL,
    [ActorUserId] int NOT NULL,
    [RecordedAt] datetime2(7) NOT NULL CONSTRAINT [DF__Commercia__Recor__66161CA2] DEFAULT (sysutcdatetime())
);
CREATE TABLE [dbo].[CommercialHistoricalImportRows] (
    [BatchId] uniqueidentifier NOT NULL,
    [Line] int NOT NULL,
    [MovementKey] nvarchar(140) COLLATE Latin1_General_100_BIN2 NULL,
    [PayloadHash] char(64) NULL,
    [DataJson] nvarchar(max) NOT NULL,
    [Observation] nvarchar(300) NULL,
    [Amount] decimal(19,2) NULL,
    [SaleDate] date NULL,
    [AppliedState] nvarchar(20) NULL
);
CREATE TABLE [dbo].[CommercialHistoricalImports] (
    [Id] uniqueidentifier NOT NULL,
    [FileName] nvarchar(255) NOT NULL,
    [FileHash] char(64) NOT NULL,
    [ActorUserId] int NOT NULL,
    [CreatedAt] datetime2(7) NOT NULL CONSTRAINT [DF__Commercia__Creat__5AA469F6] DEFAULT (sysutcdatetime()),
    [AppliedAt] datetime2(7) NULL,
    [CorrectionReason] nvarchar(500) NULL,
    [AppliedCount] int NULL
);
CREATE TABLE [dbo].[CommercialHistoricalMovementVersions] (
    [SourceDataset] varchar(80) NOT NULL,
    [SourceRow] int NOT NULL,
    [MovementKey] nvarchar(140) COLLATE Latin1_General_100_BIN2 NOT NULL,
    [PayloadHash] char(64) NOT NULL,
    [BatchId] uniqueidentifier NOT NULL,
    [Active] bit NOT NULL
);
CREATE TABLE [dbo].[CommercialLegacyHistoricalLinks] (
    [SourceDataset] varchar(80) NOT NULL,
    [SourceRow] int NOT NULL,
    [MovementKey] nvarchar(140) COLLATE Latin1_General_100_BIN2 NOT NULL,
    [BatchId] uniqueidentifier NOT NULL,
    [ActorUserId] int NOT NULL,
    [RecordedAt] datetime2(7) NOT NULL CONSTRAINT [DF__Commercia__Recor__6EAB62A3] DEFAULT (sysutcdatetime())
);
CREATE TABLE [dbo].[CommercialPortfolioChanges] (
    [OperationId] bigint NOT NULL,
    [ClientId] int NOT NULL,
    [PreviousUserId] int NULL,
    [SellerUserId] int NULL
);
CREATE TABLE [dbo].[CommercialPortfolioOperations] (
    [Id] bigint IDENTITY(1,1) NOT NULL,
    [EffectiveDate] date NOT NULL,
    [Reason] nvarchar(500) NOT NULL,
    [ActorUserId] int NOT NULL,
    [RecordedAt] datetime2(7) NOT NULL CONSTRAINT [DF__Commercia__Recor__45A94D10] DEFAULT (sysutcdatetime()),
    [ReversesId] bigint NULL
);
CREATE TABLE [dbo].[CommercialTrackingClosures] (
    [Id] bigint IDENTITY(1,1) NOT NULL,
    [PeriodId] int NOT NULL,
    [Version] int NOT NULL,
    [Cutoff] date NOT NULL,
    [ComparisonYear] smallint NOT NULL,
    [PortfolioDate] date NOT NULL,
    [RuleVersion] int NOT NULL,
    [ActorUserId] int NOT NULL,
    [ClosedAt] datetime2(7) NOT NULL CONSTRAINT [DF__Commercia__Close__54EB90A0] DEFAULT (sysutcdatetime()),
    [ReportJson] nvarchar(max) NOT NULL,
    [PortfolioJson] nvarchar(max) NOT NULL
);
CREATE TABLE [dbo].[HistoricalClientAttributionImports] (
    [Id] uniqueidentifier NOT NULL,
    [SourceYear] smallint NOT NULL,
    [FileName] nvarchar(260) NOT NULL,
    [FileHash] char(64) NOT NULL,
    [DistributionRows] int NOT NULL,
    [MatchedClients] int NOT NULL,
    [PendingClients] int NOT NULL,
    [AmbiguousClients] int NOT NULL,
    [OriginalTotal] decimal(19,2) NOT NULL,
    [UpdatedTotal] decimal(19,2) NOT NULL,
    [AppliedByUserId] int NOT NULL,
    [AppliedAt] datetime2(0) NOT NULL CONSTRAINT [DF_HistoricalClientAttributionImports_AppliedAt] DEFAULT (sysutcdatetime())
);
CREATE TABLE [dbo].[HistoricalClientSellerAssignments] (
    [SourceYear] smallint NOT NULL,
    [ClientKey] nvarchar(400) NOT NULL,
    [ClientCode] varchar(30) NULL,
    [ClientName] nvarchar(360) NOT NULL,
    [ClientNameNormalized] nvarchar(360) NOT NULL,
    [OriginalSellerCode] varchar(30) NULL,
    [OriginalSellerName] nvarchar(360) NULL,
    [UpdatedSellerName] nvarchar(160) NULL,
    [AssignedUserId] int NULL,
    [AssignedGroupId] int NULL,
    [MatchStatus] varchar(30) NOT NULL,
    [ImportBatchId] uniqueidentifier NOT NULL,
    [UpdatedByUserId] int NOT NULL,
    [UpdatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_HistoricalClientSellerAssignments_UpdatedAt] DEFAULT (sysutcdatetime())
);
CREATE TABLE [dbo].[HistoricalSalesLines] (
    [SourceDataset] varchar(80) NOT NULL,
    [SourceRow] int NOT NULL,
    [SourceYear] smallint NOT NULL,
    [SourceMonth] tinyint NOT NULL,
    [Address] nvarchar(250) NULL,
    [FamilyCode] nvarchar(30) NOT NULL,
    [FamilyName] nvarchar(180) NOT NULL,
    [BrandGroup] nvarchar(180) NOT NULL,
    [CategoryGroup] nvarchar(100) NOT NULL,
    [ProductCode] varchar(30) NOT NULL,
    [ProductDescription] nvarchar(250) NOT NULL,
    [SellerCode] varchar(30) NOT NULL,
    [SellerDescription] nvarchar(180) NOT NULL,
    [GlobalSeller] nvarchar(120) NOT NULL,
    [ClientCode] varchar(30) NOT NULL,
    [ClientName] nvarchar(180) NOT NULL,
    [InvoiceNumber] nvarchar(60) NOT NULL,
    [Quantity] decimal(19,6) NOT NULL,
    [NetSales] decimal(19,2) NOT NULL,
    [AmountPEN] decimal(19,2) NOT NULL,
    [ZoneCode] nvarchar(30) NULL,
    [ZoneName] nvarchar(100) NULL,
    [ClassificationCode] nvarchar(30) NULL,
    [ClassificationName] nvarchar(100) NULL,
    [Margin] decimal(19,6) NOT NULL,
    [SaleAtLocal] datetime2(0) NOT NULL,
    [ReasonCode] nvarchar(30) NOT NULL,
    [ReasonDescription] nvarchar(100) NOT NULL,
    [Uom] nvarchar(20) NOT NULL,
    [PackFactor] int NOT NULL,
    [Boxes] decimal(19,6) NOT NULL,
    [Units] decimal(19,6) NOT NULL,
    [Cost] decimal(19,6) NOT NULL,
    [WarehouseCode] nvarchar(30) NOT NULL,
    [SourceStockBoxes] decimal(19,6) NOT NULL,
    [SourceStockUnits] decimal(19,6) NOT NULL,
    [SoldUnits] decimal(19,6) NOT NULL,
    [Ubigeo] nvarchar(30) NULL,
    [District] nvarchar(100) NULL,
    [Province] nvarchar(100) NULL,
    [Department] nvarchar(100) NULL,
    [TimeEstimated] bit NOT NULL
);
CREATE TABLE [dbo].[HistoricalSalesReferenceCells] (
    [SourceDataset] varchar(80) NOT NULL,
    [SheetName] nvarchar(80) NOT NULL,
    [SourceRow] int NOT NULL,
    [SourceColumn] int NOT NULL,
    [TextValue] nvarchar(500) NULL,
    [NumericValue] decimal(28,12) NULL,
    [DateValue] datetime2(0) NULL
);
CREATE TABLE [dbo].[OrderFulfillmentEvents] (
    [Id] int IDENTITY(1,1) NOT NULL,
    [OrderId] int NOT NULL,
    [Status] varchar(20) NOT NULL,
    [ActorUserId] int NOT NULL,
    [CreatedAt] datetime2(7) NOT NULL CONSTRAINT [DF__OrderFulf__Creat__2BFE89A6] DEFAULT (sysutcdatetime())
);
CREATE TABLE [dbo].[OrderInvoices] (
    [Id] bigint IDENTITY(1,1) NOT NULL,
    [OrderId] int NOT NULL,
    [Version] int NOT NULL,
    [InvoiceNumber] nvarchar(60) NOT NULL,
    [FileName] nvarchar(255) NOT NULL,
    [ContentType] varchar(100) NOT NULL,
    [FileLength] bigint NOT NULL,
    [FileHash] char(64) NOT NULL,
    [PdfData] varbinary(max) NULL,
    [Status] varchar(12) NOT NULL CONSTRAINT [DF_OrderInvoices_Status] DEFAULT ('Active'),
    [UploadedByUserId] int NOT NULL,
    [CreatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_OrderInvoices_CreatedAt] DEFAULT (sysutcdatetime()),
    [EndedAt] datetime2(0) NULL,
    [EndedByUserId] int NULL,
    [EndReason] nvarchar(500) NULL,
    [StoragePath] nvarchar(500) NULL
);
CREATE TABLE [dbo].[OrderItems] (
    [Id] int IDENTITY(1,1) NOT NULL,
    [OrderId] int NOT NULL,
    [ProductCode] varchar(30) NOT NULL,
    [Quantity] decimal(18,3) NOT NULL,
    [UnitPrice] decimal(18,2) NOT NULL,
    [SaleType] varchar(10) NOT NULL CONSTRAINT [DF_OrderItems_SaleType] DEFAULT ('Unidad'),
    [Pack] int NOT NULL CONSTRAINT [DF_OrderItems_Pack] DEFAULT ((1)),
    [QuantityUnits] decimal(18,3) NOT NULL CONSTRAINT [DF_OrderItems_QuantityUnits] DEFAULT ((0)),
    [BoxQuantity] decimal(18,3) NOT NULL CONSTRAINT [DF_OrderItems_BoxQuantity] DEFAULT ((0)),
    [UnitQuantity] decimal(18,3) NOT NULL CONSTRAINT [DF_OrderItems_UnitQuantity] DEFAULT ((0))
);
CREATE TABLE [dbo].[Orders] (
    [Id] int IDENTITY(1,1) NOT NULL,
    [Number] varchar(40) NOT NULL,
    [ClientId] int NOT NULL,
    [SellerId] int NOT NULL,
    [DeliveryAddress] nvarchar(250) NOT NULL CONSTRAINT [DF_Orders_DeliveryAddress] DEFAULT (N''),
    [DeliveryNotes] nvarchar(500) NOT NULL CONSTRAINT [DF_Orders_DeliveryNotes] DEFAULT (N''),
    [PaymentTerms] nvarchar(100) NOT NULL CONSTRAINT [DF_Orders_PaymentTerms] DEFAULT (N''),
    [CreatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_Orders_CreatedAt] DEFAULT (sysutcdatetime()),
    [SellerCode] varchar(30) NULL,
    [SequenceYear] int NULL,
    [SequenceMonth] int NULL,
    [SequenceNo] int NULL,
    [Status] varchar(15) NOT NULL CONSTRAINT [DF_Orders_Status_Pending] DEFAULT ('Pending'),
    [StockRestored] bit NOT NULL CONSTRAINT [DF_Orders_StockRestored] DEFAULT ((0)),
    [ClientName] nvarchar(180) NULL,
    [ClientCode] varchar(30) NULL,
    [ClientRuc] varchar(20) NULL,
    [FiscalAddress] nvarchar(250) NULL,
    [FulfillmentStatus] varchar(20) NOT NULL CONSTRAINT [DF_Orders_FulfillmentStatus] DEFAULT ('AwaitingBilling'),
    [SaleCondition] varchar(20) NOT NULL CONSTRAINT [DF_Orders_SaleCondition] DEFAULT ('Sale'),
    [OrderTermsJson] nvarchar(max) NULL
);
CREATE TABLE [dbo].[Products] (
    [Code] varchar(30) NOT NULL,
    [Description] nvarchar(250) NOT NULL,
    [Size] nvarchar(60) NOT NULL CONSTRAINT [DF_Products_Size] DEFAULT (N''),
    [Pack] int NOT NULL CONSTRAINT [DF_Products_Pack] DEFAULT ((1)),
    [Stock] decimal(18,3) NOT NULL CONSTRAINT [DF_Products_Stock] DEFAULT ((0)),
    [UnitPrice] decimal(18,2) NOT NULL CONSTRAINT [DF_Products_UnitPrice] DEFAULT ((0)),
    [UpdatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_Products_UpdatedAt] DEFAULT (sysutcdatetime()),
    [StockUnits] decimal(18,3) NOT NULL CONSTRAINT [DF_Products_StockUnits] DEFAULT ((0)),
    [TotalStock] decimal(18,3) NOT NULL CONSTRAINT [DF_Products_TotalStock] DEFAULT ((0)),
    [InCurrentStock] bit NOT NULL CONSTRAINT [DF_Products_InCurrentStock] DEFAULT ((1)),
    [Brand] nvarchar(100) NOT NULL CONSTRAINT [DF_Products_Brand] DEFAULT (''),
    [Family] nvarchar(100) NOT NULL CONSTRAINT [DF_Products_Family] DEFAULT ('')
);
CREATE TABLE [dbo].[SalesTrackingAudit] (
    [Id] bigint IDENTITY(1,1) NOT NULL,
    [PeriodId] int NOT NULL,
    [SellerCode] varchar(30) NULL,
    [Action] varchar(20) NOT NULL,
    [Quota] decimal(18,2) NULL,
    [Confirmed] decimal(18,2) NULL,
    [Opportunity] decimal(18,2) NULL,
    [NoOrders] decimal(18,2) NULL,
    [CutoffDate] date NOT NULL,
    [ActorUserId] int NOT NULL,
    [CreatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_SalesTrackingAudit_CreatedAt] DEFAULT (sysutcdatetime())
);
CREATE TABLE [dbo].[SalesTrackingEntries] (
    [Id] bigint IDENTITY(1,1) NOT NULL,
    [PeriodId] int NOT NULL,
    [SellerCode] varchar(30) NOT NULL,
    [Quota] decimal(18,2) NOT NULL CONSTRAINT [DF_SalesTrackingEntries_Quota] DEFAULT ((0)),
    [Confirmed] decimal(18,2) NOT NULL CONSTRAINT [DF_SalesTrackingEntries_Confirmed] DEFAULT ((0)),
    [Opportunity] decimal(18,2) NOT NULL CONSTRAINT [DF_SalesTrackingEntries_Opportunity] DEFAULT ((0)),
    [NoOrders] decimal(18,2) NOT NULL CONSTRAINT [DF_SalesTrackingEntries_NoOrders] DEFAULT ((0)),
    [UpdatedByUserId] int NOT NULL,
    [UpdatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_SalesTrackingEntries_UpdatedAt] DEFAULT (sysutcdatetime()),
    [RowVersion] timestamp NOT NULL
);
CREATE TABLE [dbo].[SalesTrackingGroupAudit] (
    [Id] bigint IDENTITY(1,1) NOT NULL,
    [PeriodId] int NOT NULL,
    [ColumnKey] varchar(40) NULL,
    [Action] varchar(20) NOT NULL,
    [Quota] decimal(18,2) NULL,
    [Confirmed] decimal(18,2) NULL,
    [Opportunity] decimal(18,2) NULL,
    [NoOrders] decimal(18,2) NULL,
    [CutoffDate] date NOT NULL,
    [ActorUserId] int NOT NULL,
    [CreatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_SalesTrackingGroupAudit_CreatedAt] DEFAULT (sysutcdatetime())
);
CREATE TABLE [dbo].[SalesTrackingGroupCodes] (
    [GroupId] int NOT NULL,
    [SellerCode] varchar(30) NOT NULL,
    [UpdatedByUserId] int NOT NULL,
    [UpdatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_SalesTrackingGroupCodes_UpdatedAt] DEFAULT (sysutcdatetime())
);
CREATE TABLE [dbo].[SalesTrackingGroupEntries] (
    [Id] bigint IDENTITY(1,1) NOT NULL,
    [PeriodId] int NOT NULL,
    [ColumnKey] varchar(40) NOT NULL,
    [Quota] decimal(18,2) NOT NULL CONSTRAINT [DF_SalesTrackingGroupEntries_Quota] DEFAULT ((0)),
    [Confirmed] decimal(18,2) NOT NULL CONSTRAINT [DF_SalesTrackingGroupEntries_Confirmed] DEFAULT ((0)),
    [Opportunity] decimal(18,2) NOT NULL CONSTRAINT [DF_SalesTrackingGroupEntries_Opportunity] DEFAULT ((0)),
    [NoOrders] decimal(18,2) NOT NULL CONSTRAINT [DF_SalesTrackingGroupEntries_NoOrders] DEFAULT ((0)),
    [UpdatedByUserId] int NOT NULL,
    [UpdatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_SalesTrackingGroupEntries_UpdatedAt] DEFAULT (sysutcdatetime()),
    [RowVersion] timestamp NOT NULL
);
CREATE TABLE [dbo].[SalesTrackingGroups] (
    [Id] int IDENTITY(1,1) NOT NULL,
    [Name] nvarchar(120) NOT NULL,
    [GroupType] varchar(12) NOT NULL CONSTRAINT [DF_SalesTrackingGroups_Type] DEFAULT ('Seller'),
    [Active] bit NOT NULL CONSTRAINT [DF_SalesTrackingGroups_Active] DEFAULT ((1)),
    [CreatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_SalesTrackingGroups_CreatedAt] DEFAULT (sysutcdatetime()),
    [UpdatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_SalesTrackingGroups_UpdatedAt] DEFAULT (sysutcdatetime())
);
CREATE TABLE [dbo].[SalesTrackingPeriods] (
    [Id] int IDENTITY(1,1) NOT NULL,
    [Year] smallint NOT NULL,
    [Month] tinyint NOT NULL,
    [CutoffDate] date NOT NULL,
    [Status] varchar(12) NOT NULL CONSTRAINT [DF_SalesTrackingPeriods_Status] DEFAULT ('Open'),
    [CreatedByUserId] int NOT NULL,
    [CreatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_SalesTrackingPeriods_CreatedAt] DEFAULT (sysutcdatetime()),
    [UpdatedByUserId] int NOT NULL,
    [UpdatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_SalesTrackingPeriods_UpdatedAt] DEFAULT (sysutcdatetime()),
    [ClosedByUserId] int NULL,
    [ClosedAt] datetime2(0) NULL
);
CREATE TABLE [dbo].[Sellers] (
    [Code] varchar(30) NOT NULL,
    [Name] nvarchar(180) NOT NULL,
    [Division] nvarchar(120) NOT NULL CONSTRAINT [DF_Sellers_Division] DEFAULT (N''),
    [Active] bit NOT NULL CONSTRAINT [DF_Sellers_Active] DEFAULT ((1)),
    [UpdatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_Sellers_UpdatedAt] DEFAULT (sysutcdatetime())
);
CREATE TABLE [dbo].[Users] (
    [Id] int IDENTITY(1,1) NOT NULL,
    [UserName] nvarchar(40) NOT NULL,
    [PasswordHash] nvarchar(200) NOT NULL,
    [Role] varchar(10) NOT NULL,
    [Active] bit NOT NULL CONSTRAINT [DF_Users_Active] DEFAULT ((1)),
    [SellerCode] varchar(30) NULL,
    [ApprovalArea] varchar(20) NULL,
    [FirstName] nvarchar(100) NULL,
    [LastName] nvarchar(100) NULL,
    [Email] nvarchar(180) NULL,
    [Phone] nvarchar(40) NULL,
    [CreatedAt] datetime2(0) NOT NULL CONSTRAINT [DF_Users_CreatedAt] DEFAULT (sysutcdatetime()),
    [NormalizedUserName] AS (upper(ltrim(rtrim([UserName])))) PERSISTED
);
CREATE TABLE [dbo].[UserSellerCodes] (
    [UserId] int NOT NULL,
    [SellerCode] varchar(30) NOT NULL
);
ALTER TABLE dbo.[Clients] ADD CONSTRAINT [PK_Clients] PRIMARY KEY CLUSTERED ([Id] ASC);
ALTER TABLE dbo.[Clients] ADD CONSTRAINT [UQ_Clients_Ruc] UNIQUE NONCLUSTERED ([Ruc] ASC);
ALTER TABLE dbo.[Clients] ADD CONSTRAINT [UQ_Clients_Code] UNIQUE NONCLUSTERED ([Code] ASC);
ALTER TABLE dbo.[CommercialClassificationRules] ADD CONSTRAINT [PK__Commerci__3214EC073B696353] PRIMARY KEY CLUSTERED ([Id] ASC);
CREATE NONCLUSTERED INDEX [IX_CommercialRules_Key] ON dbo.[CommercialClassificationRules] ([SourceCategory] ASC, [SellerCode] ASC, [Id] DESC) INCLUDE ([TargetCategory]);
ALTER TABLE dbo.[CommercialHistoricalImportRows] ADD CONSTRAINT [PK_CommercialHistoricalImportRows] PRIMARY KEY CLUSTERED ([BatchId] ASC, [Line] ASC);
ALTER TABLE dbo.[CommercialHistoricalImports] ADD CONSTRAINT [PK__Commerci__3214EC07F794F1C1] PRIMARY KEY CLUSTERED ([Id] ASC);
CREATE NONCLUSTERED INDEX [IX_CommercialHistoricalImports_Hash] ON dbo.[CommercialHistoricalImports] ([FileHash] ASC, [AppliedAt] ASC);
ALTER TABLE dbo.[CommercialHistoricalMovementVersions] ADD CONSTRAINT [PK_CommercialHistoricalMovementVersions] PRIMARY KEY CLUSTERED ([SourceDataset] ASC, [SourceRow] ASC);
CREATE UNIQUE NONCLUSTERED INDEX [UX_CommercialHistoricalMovement_Active] ON dbo.[CommercialHistoricalMovementVersions] ([MovementKey] ASC) WHERE ([Active]=(1));
ALTER TABLE dbo.[CommercialLegacyHistoricalLinks] ADD CONSTRAINT [PK_CommercialLegacyHistoricalLinks] PRIMARY KEY CLUSTERED ([SourceDataset] ASC, [SourceRow] ASC);
ALTER TABLE dbo.[CommercialLegacyHistoricalLinks] ADD CONSTRAINT [UQ__Commerci__AACDEF7D75FF5AC8] UNIQUE NONCLUSTERED ([MovementKey] ASC);
ALTER TABLE dbo.[CommercialPortfolioChanges] ADD CONSTRAINT [PK_PortfolioChanges] PRIMARY KEY CLUSTERED ([OperationId] ASC, [ClientId] ASC);
CREATE NONCLUSTERED INDEX [IX_Portfolio_Client] ON dbo.[CommercialPortfolioChanges] ([ClientId] ASC, [OperationId] DESC) INCLUDE ([PreviousUserId], [SellerUserId]);
ALTER TABLE dbo.[CommercialPortfolioOperations] ADD CONSTRAINT [PK__Commerci__3214EC07ABB05F94] PRIMARY KEY CLUSTERED ([Id] ASC);
CREATE UNIQUE NONCLUSTERED INDEX [UX_Portfolio_Reversal] ON dbo.[CommercialPortfolioOperations] ([ReversesId] ASC) WHERE ([ReversesId] IS NOT NULL);
ALTER TABLE dbo.[CommercialTrackingClosures] ADD CONSTRAINT [PK__Commerci__3214EC0768FD15E8] PRIMARY KEY CLUSTERED ([Id] ASC);
ALTER TABLE dbo.[CommercialTrackingClosures] ADD CONSTRAINT [UX_CommercialClosure_Version] UNIQUE NONCLUSTERED ([PeriodId] ASC, [Version] ASC);
ALTER TABLE dbo.[HistoricalClientAttributionImports] ADD CONSTRAINT [PK_HistoricalClientAttributionImports] PRIMARY KEY CLUSTERED ([Id] ASC);
CREATE UNIQUE NONCLUSTERED INDEX [UX_HistoricalClientAttributionImports_Hash] ON dbo.[HistoricalClientAttributionImports] ([SourceYear] ASC, [FileHash] ASC);
ALTER TABLE dbo.[HistoricalClientSellerAssignments] ADD CONSTRAINT [PK_HistoricalClientSellerAssignments] PRIMARY KEY CLUSTERED ([SourceYear] ASC, [ClientKey] ASC);
CREATE NONCLUSTERED INDEX [IX_HistoricalClientSellerAssignments_ClientCode] ON dbo.[HistoricalClientSellerAssignments] ([SourceYear] ASC, [ClientCode] ASC) WHERE ([ClientCode] IS NOT NULL);
CREATE NONCLUSTERED INDEX [IX_HistoricalClientSellerAssignments_Status] ON dbo.[HistoricalClientSellerAssignments] ([SourceYear] ASC, [MatchStatus] ASC);
ALTER TABLE dbo.[HistoricalSalesLines] ADD CONSTRAINT [PK_HistoricalSalesLines] PRIMARY KEY CLUSTERED ([SourceDataset] ASC, [SourceRow] ASC);
CREATE NONCLUSTERED INDEX [IX_HistoricalSalesLines_DateSeller] ON dbo.[HistoricalSalesLines] ([SaleAtLocal] ASC, [SellerCode] ASC) INCLUDE ([AmountPEN], [GlobalSeller], [CategoryGroup]);
CREATE NONCLUSTERED INDEX [IX_CommercialHistorical_Date] ON dbo.[HistoricalSalesLines] ([SaleAtLocal] ASC) INCLUDE ([SourceDataset], [SourceRow], [ClientCode], [SellerCode], [CategoryGroup], [AmountPEN]);
ALTER TABLE dbo.[HistoricalSalesReferenceCells] ADD CONSTRAINT [PK_HistoricalSalesReferenceCells] PRIMARY KEY CLUSTERED ([SourceDataset] ASC, [SheetName] ASC, [SourceRow] ASC, [SourceColumn] ASC);
ALTER TABLE dbo.[OrderFulfillmentEvents] ADD CONSTRAINT [PK__OrderFul__3214EC0776EB3B61] PRIMARY KEY CLUSTERED ([Id] ASC);
ALTER TABLE dbo.[OrderInvoices] ADD CONSTRAINT [PK_OrderInvoices] PRIMARY KEY CLUSTERED ([Id] ASC);
CREATE UNIQUE NONCLUSTERED INDEX [UX_OrderInvoices_ActiveOrder] ON dbo.[OrderInvoices] ([OrderId] ASC) WHERE ([Status]='Active');
CREATE UNIQUE NONCLUSTERED INDEX [UX_OrderInvoices_OrderVersion] ON dbo.[OrderInvoices] ([OrderId] ASC, [Version] ASC);
CREATE NONCLUSTERED INDEX [IX_OrderInvoices_Number] ON dbo.[OrderInvoices] ([InvoiceNumber] ASC);
CREATE UNIQUE NONCLUSTERED INDEX [UX_OrderInvoices_StoragePath] ON dbo.[OrderInvoices] ([StoragePath] ASC) WHERE ([StoragePath] IS NOT NULL);
ALTER TABLE dbo.[OrderItems] ADD CONSTRAINT [PK_OrderItems] PRIMARY KEY CLUSTERED ([Id] ASC);
ALTER TABLE dbo.[Orders] ADD CONSTRAINT [PK_Orders] PRIMARY KEY CLUSTERED ([Id] ASC);
ALTER TABLE dbo.[Orders] ADD CONSTRAINT [UQ_Orders_Number] UNIQUE NONCLUSTERED ([Number] ASC);
CREATE UNIQUE NONCLUSTERED INDEX [UX_Orders_CodePeriodSequence] ON dbo.[Orders] ([SellerCode] ASC, [SequenceYear] ASC, [SequenceMonth] ASC, [SequenceNo] ASC) WHERE ([SequenceNo] IS NOT NULL AND [SellerCode] IS NOT NULL);
CREATE NONCLUSTERED INDEX [IX_Orders_SellerId_CreatedAt] ON dbo.[Orders] ([SellerId] ASC, [CreatedAt] DESC);
CREATE NONCLUSTERED INDEX [IX_Orders_Status_CreatedAt] ON dbo.[Orders] ([Status] ASC, [CreatedAt] DESC);
ALTER TABLE dbo.[Products] ADD CONSTRAINT [PK_Products] PRIMARY KEY CLUSTERED ([Code] ASC);
ALTER TABLE dbo.[SalesTrackingAudit] ADD CONSTRAINT [PK_SalesTrackingAudit] PRIMARY KEY CLUSTERED ([Id] ASC);
CREATE NONCLUSTERED INDEX [IX_SalesTrackingAudit_PeriodSeller] ON dbo.[SalesTrackingAudit] ([PeriodId] ASC, [SellerCode] ASC, [CreatedAt] DESC);
ALTER TABLE dbo.[SalesTrackingEntries] ADD CONSTRAINT [PK_SalesTrackingEntries] PRIMARY KEY CLUSTERED ([Id] ASC);
ALTER TABLE dbo.[SalesTrackingEntries] ADD CONSTRAINT [UQ_SalesTrackingEntries_PeriodSeller] UNIQUE NONCLUSTERED ([PeriodId] ASC, [SellerCode] ASC);
CREATE NONCLUSTERED INDEX [IX_SalesTrackingEntries_SellerPeriod] ON dbo.[SalesTrackingEntries] ([SellerCode] ASC, [PeriodId] ASC);
ALTER TABLE dbo.[SalesTrackingGroupAudit] ADD CONSTRAINT [PK_SalesTrackingGroupAudit] PRIMARY KEY CLUSTERED ([Id] ASC);
CREATE NONCLUSTERED INDEX [IX_SalesTrackingGroupAudit_Column] ON dbo.[SalesTrackingGroupAudit] ([PeriodId] ASC, [ColumnKey] ASC, [CreatedAt] DESC);
ALTER TABLE dbo.[SalesTrackingGroupCodes] ADD CONSTRAINT [PK_SalesTrackingGroupCodes] PRIMARY KEY CLUSTERED ([SellerCode] ASC);
CREATE NONCLUSTERED INDEX [IX_SalesTrackingGroupCodes_Group] ON dbo.[SalesTrackingGroupCodes] ([GroupId] ASC);
ALTER TABLE dbo.[SalesTrackingGroupEntries] ADD CONSTRAINT [PK_SalesTrackingGroupEntries] PRIMARY KEY CLUSTERED ([Id] ASC);
ALTER TABLE dbo.[SalesTrackingGroupEntries] ADD CONSTRAINT [UQ_SalesTrackingGroupEntries_PeriodColumn] UNIQUE NONCLUSTERED ([PeriodId] ASC, [ColumnKey] ASC);
ALTER TABLE dbo.[SalesTrackingGroups] ADD CONSTRAINT [PK_SalesTrackingGroups] PRIMARY KEY CLUSTERED ([Id] ASC);
ALTER TABLE dbo.[SalesTrackingGroups] ADD CONSTRAINT [UQ_SalesTrackingGroups_Name] UNIQUE NONCLUSTERED ([Name] ASC);
CREATE UNIQUE NONCLUSTERED INDEX [UX_SalesTrackingGroups_Retail] ON dbo.[SalesTrackingGroups] ([GroupType] ASC) WHERE ([GroupType]='Retail' AND [Active]=(1));
ALTER TABLE dbo.[SalesTrackingPeriods] ADD CONSTRAINT [PK_SalesTrackingPeriods] PRIMARY KEY CLUSTERED ([Id] ASC);
ALTER TABLE dbo.[SalesTrackingPeriods] ADD CONSTRAINT [UQ_SalesTrackingPeriods_Period] UNIQUE NONCLUSTERED ([Year] ASC, [Month] ASC);
ALTER TABLE dbo.[Sellers] ADD CONSTRAINT [PK_Sellers] PRIMARY KEY CLUSTERED ([Code] ASC);
ALTER TABLE dbo.[Users] ADD CONSTRAINT [PK_Users] PRIMARY KEY CLUSTERED ([Id] ASC);
ALTER TABLE dbo.[Users] ADD CONSTRAINT [UQ_Users_UserName] UNIQUE NONCLUSTERED ([UserName] ASC);
CREATE UNIQUE NONCLUSTERED INDEX [UX_Users_NormalizedUserName] ON dbo.[Users] ([NormalizedUserName] ASC);
ALTER TABLE dbo.[UserSellerCodes] ADD CONSTRAINT [PK_UserSellerCodes] PRIMARY KEY CLUSTERED ([UserId] ASC, [SellerCode] ASC);
ALTER TABLE dbo.[CommercialClassificationRules] WITH CHECK ADD CONSTRAINT [CK__Commercia__Targe__642DD430] CHECK ([TargetCategory]='OTROS' OR [TargetCategory]='OFICINA' OR [TargetCategory]='AUTOSERVICIOS' OR [TargetCategory]='LIMPIEZA' OR [TargetCategory]='ALIMENTOS' OR [TargetCategory]='LICORES');
ALTER TABLE dbo.[CommercialHistoricalImportRows] WITH CHECK ADD CONSTRAINT [CK__Commercia__DataJ__5E74FADA] CHECK (isjson([DataJson])=(1));
ALTER TABLE dbo.[CommercialPortfolioChanges] WITH CHECK ADD CONSTRAINT [CK_Portfolio_ActualChange] CHECK (isnull([PreviousUserId],(0))<>isnull([SellerUserId],(0)));
ALTER TABLE dbo.[CommercialTrackingClosures] WITH CHECK ADD CONSTRAINT [CK__Commercia__Repor__55DFB4D9] CHECK (isjson([ReportJson])=(1));
ALTER TABLE dbo.[CommercialTrackingClosures] WITH CHECK ADD CONSTRAINT [CK__Commercia__Portf__56D3D912] CHECK (isjson([PortfolioJson])=(1));
ALTER TABLE dbo.[HistoricalClientAttributionImports] WITH CHECK ADD CONSTRAINT [CK_HistoricalClientAttributionImports_Year] CHECK ([SourceYear]=(2025));
ALTER TABLE dbo.[HistoricalClientSellerAssignments] WITH CHECK ADD CONSTRAINT [CK_HistoricalClientSellerAssignments_Year] CHECK ([SourceYear]=(2025));
ALTER TABLE dbo.[HistoricalClientSellerAssignments] WITH CHECK ADD CONSTRAINT [CK_HistoricalClientSellerAssignments_Status] CHECK ([MatchStatus]='SELLER_NOT_FOUND' OR [MatchStatus]='AMBIGUOUS' OR [MatchStatus]='UNMATCHED' OR [MatchStatus]='MATCHED');
ALTER TABLE dbo.[HistoricalClientSellerAssignments] WITH CHECK ADD CONSTRAINT [CK_HistoricalClientSellerAssignments_Target] CHECK (NOT ([AssignedUserId] IS NOT NULL AND [AssignedGroupId] IS NOT NULL));
ALTER TABLE dbo.[OrderInvoices] WITH CHECK ADD CONSTRAINT [CK_OrderInvoices_Status] CHECK ([Status]='Annulled' OR [Status]='Replaced' OR [Status]='Active');
ALTER TABLE dbo.[OrderInvoices] WITH CHECK ADD CONSTRAINT [CK_OrderInvoices_Version] CHECK ([Version]>(0));
ALTER TABLE dbo.[OrderInvoices] WITH CHECK ADD CONSTRAINT [CK_OrderInvoices_FileLength] CHECK ([FileLength]>(0));
ALTER TABLE dbo.[OrderInvoices] WITH CHECK ADD CONSTRAINT [CK_OrderInvoices_DocumentSource] CHECK ([PdfData] IS NOT NULL OR [StoragePath] IS NOT NULL);
ALTER TABLE dbo.[OrderItems] WITH CHECK ADD CONSTRAINT [CK_OrderItems_MixedQuantities] CHECK ([BoxQuantity]>=(0) AND [UnitQuantity]>=(0) AND [BoxQuantity]=floor([BoxQuantity]) AND [UnitQuantity]=floor([UnitQuantity]) AND ([BoxQuantity]+[UnitQuantity])>(0));
ALTER TABLE dbo.[OrderItems] WITH CHECK ADD CONSTRAINT [CK_OrderItems_Quantity] CHECK ([Quantity]>(0));
ALTER TABLE dbo.[OrderItems] WITH CHECK ADD CONSTRAINT [CK_OrderItems_UnitPrice] CHECK ([UnitPrice]>=(0));
ALTER TABLE dbo.[Orders] WITH CHECK ADD CONSTRAINT [CK_Orders_FulfillmentStatus_v2] CHECK ([FulfillmentStatus]='DeliveryRejected' OR [FulfillmentStatus]='Delivered' OR [FulfillmentStatus]='InTransit' OR [FulfillmentStatus]='Ready' OR [FulfillmentStatus]='Picking' OR [FulfillmentStatus]='Billed' OR [FulfillmentStatus]='AwaitingBilling');
ALTER TABLE dbo.[Orders] WITH CHECK ADD CONSTRAINT [CK_Orders_SaleCondition] CHECK ([SaleCondition]='SampleReturn' OR [SaleCondition]='SampleNoReturn' OR [SaleCondition]='Sale');
ALTER TABLE dbo.[Orders] WITH CHECK ADD CONSTRAINT [CK_Orders_OrderTermsJson] CHECK (isjson([OrderTermsJson])=(1));
ALTER TABLE dbo.[Orders] WITH CHECK ADD CONSTRAINT [CK_Orders_Status_Workflow] CHECK ([Status]='Annulled' OR [Status]='Accepted' OR [Status]='Observed' OR [Status]='Pending');
ALTER TABLE dbo.[Orders] WITH CHECK ADD CONSTRAINT [CK_Orders_Sequence] CHECK ([SequenceYear] IS NULL AND [SequenceMonth] IS NULL AND [SequenceNo] IS NULL OR [SequenceYear]>=(2000) AND ([SequenceMonth]>=(1) AND [SequenceMonth]<=(12)) AND [SequenceNo]>(0));
ALTER TABLE dbo.[Products] WITH CHECK ADD CONSTRAINT [CK_Products_StockUnits] CHECK ([StockUnits]>=(0));
ALTER TABLE dbo.[Products] WITH CHECK ADD CONSTRAINT [CK_Products_Pack] CHECK ([Pack]>(0));
ALTER TABLE dbo.[Products] WITH CHECK ADD CONSTRAINT [CK_Products_Stock] CHECK ([Stock]>=(0));
ALTER TABLE dbo.[Products] WITH CHECK ADD CONSTRAINT [CK_Products_UnitPrice] CHECK ([UnitPrice]>=(0));
ALTER TABLE dbo.[SalesTrackingEntries] WITH CHECK ADD CONSTRAINT [CK_SalesTrackingEntries_Amounts] CHECK ([Quota]>=(0) AND [Confirmed]>=(0) AND [Opportunity]>=(0) AND [NoOrders]>=(0));
ALTER TABLE dbo.[SalesTrackingGroupEntries] WITH CHECK ADD CONSTRAINT [CK_SalesTrackingGroupEntries_Amounts] CHECK ([Quota]>=(0) AND [Confirmed]>=(0) AND [Opportunity]>=(0) AND [NoOrders]>=(0));
ALTER TABLE dbo.[SalesTrackingGroups] WITH CHECK ADD CONSTRAINT [CK_SalesTrackingGroups_Type] CHECK ([GroupType]='Retail' OR [GroupType]='Seller');
ALTER TABLE dbo.[SalesTrackingPeriods] WITH CHECK ADD CONSTRAINT [CK_SalesTrackingPeriods_Month] CHECK ([Month]>=(1) AND [Month]<=(12));
ALTER TABLE dbo.[SalesTrackingPeriods] WITH CHECK ADD CONSTRAINT [CK_SalesTrackingPeriods_Status] CHECK ([Status]='Closed' OR [Status]='Open');
ALTER TABLE dbo.[Users] WITH CHECK ADD CONSTRAINT [CK_Users_Role_Demo] CHECK ([Role]='Warehouse' OR [Role]='Billing' OR [Role]='Approver' OR [Role]='Seller' OR [Role]='Admin');
ALTER TABLE dbo.[Clients] WITH CHECK ADD CONSTRAINT [FK_Clients_Sellers] FOREIGN KEY ([SellerCode]) REFERENCES [dbo].[Sellers] ([Code]);
ALTER TABLE dbo.[CommercialClassificationRules] WITH CHECK ADD CONSTRAINT [FK__Commercia__Actor__6521F869] FOREIGN KEY ([ActorUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[CommercialHistoricalImportRows] WITH CHECK ADD CONSTRAINT [FK__Commercia__Batch__5D80D6A1] FOREIGN KEY ([BatchId]) REFERENCES [dbo].[CommercialHistoricalImports] ([Id]);
ALTER TABLE dbo.[CommercialHistoricalImports] WITH CHECK ADD CONSTRAINT [FK__Commercia__Actor__59B045BD] FOREIGN KEY ([ActorUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[CommercialHistoricalMovementVersions] WITH CHECK ADD CONSTRAINT [FK_CommercialHistoricalMovementVersions_Import] FOREIGN KEY ([BatchId], [SourceRow]) REFERENCES [dbo].[CommercialHistoricalImportRows] ([BatchId], [Line]);
ALTER TABLE dbo.[CommercialLegacyHistoricalLinks] WITH CHECK ADD CONSTRAINT [FK__Commercia__Batch__6CC31A31] FOREIGN KEY ([BatchId]) REFERENCES [dbo].[CommercialHistoricalImports] ([Id]);
ALTER TABLE dbo.[CommercialLegacyHistoricalLinks] WITH CHECK ADD CONSTRAINT [FK__Commercia__Actor__6DB73E6A] FOREIGN KEY ([ActorUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[CommercialPortfolioChanges] WITH CHECK ADD CONSTRAINT [FK__Commercia__Opera__4979DDF4] FOREIGN KEY ([OperationId]) REFERENCES [dbo].[CommercialPortfolioOperations] ([Id]);
ALTER TABLE dbo.[CommercialPortfolioChanges] WITH CHECK ADD CONSTRAINT [FK__Commercia__Clien__4A6E022D] FOREIGN KEY ([ClientId]) REFERENCES [dbo].[Clients] ([Id]);
ALTER TABLE dbo.[CommercialPortfolioChanges] WITH CHECK ADD CONSTRAINT [FK__Commercia__Previ__4B622666] FOREIGN KEY ([PreviousUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[CommercialPortfolioChanges] WITH CHECK ADD CONSTRAINT [FK__Commercia__Selle__4C564A9F] FOREIGN KEY ([SellerUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[CommercialPortfolioOperations] WITH CHECK ADD CONSTRAINT [FK__Commercia__Actor__44B528D7] FOREIGN KEY ([ActorUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[CommercialPortfolioOperations] WITH CHECK ADD CONSTRAINT [FK__Commercia__Rever__469D7149] FOREIGN KEY ([ReversesId]) REFERENCES [dbo].[CommercialPortfolioOperations] ([Id]);
ALTER TABLE dbo.[CommercialTrackingClosures] WITH CHECK ADD CONSTRAINT [FK__Commercia__Perio__5303482E] FOREIGN KEY ([PeriodId]) REFERENCES [dbo].[SalesTrackingPeriods] ([Id]);
ALTER TABLE dbo.[CommercialTrackingClosures] WITH CHECK ADD CONSTRAINT [FK__Commercia__Actor__53F76C67] FOREIGN KEY ([ActorUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[HistoricalClientAttributionImports] WITH CHECK ADD CONSTRAINT [FK_HistoricalClientAttributionImports_User] FOREIGN KEY ([AppliedByUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[HistoricalClientSellerAssignments] WITH CHECK ADD CONSTRAINT [FK_HistoricalClientSellerAssignments_User] FOREIGN KEY ([AssignedUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[HistoricalClientSellerAssignments] WITH CHECK ADD CONSTRAINT [FK_HistoricalClientSellerAssignments_Group] FOREIGN KEY ([AssignedGroupId]) REFERENCES [dbo].[SalesTrackingGroups] ([Id]);
ALTER TABLE dbo.[HistoricalClientSellerAssignments] WITH CHECK ADD CONSTRAINT [FK_HistoricalClientSellerAssignments_UpdatedBy] FOREIGN KEY ([UpdatedByUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[OrderFulfillmentEvents] WITH CHECK ADD CONSTRAINT [FK__OrderFulf__Order__2A164134] FOREIGN KEY ([OrderId]) REFERENCES [dbo].[Orders] ([Id]);
ALTER TABLE dbo.[OrderFulfillmentEvents] WITH CHECK ADD CONSTRAINT [FK__OrderFulf__Actor__2B0A656D] FOREIGN KEY ([ActorUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[OrderInvoices] WITH CHECK ADD CONSTRAINT [FK_OrderInvoices_Orders] FOREIGN KEY ([OrderId]) REFERENCES [dbo].[Orders] ([Id]);
ALTER TABLE dbo.[OrderInvoices] WITH CHECK ADD CONSTRAINT [FK_OrderInvoices_UploadedBy] FOREIGN KEY ([UploadedByUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[OrderInvoices] WITH CHECK ADD CONSTRAINT [FK_OrderInvoices_EndedBy] FOREIGN KEY ([EndedByUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[OrderItems] WITH CHECK ADD CONSTRAINT [FK_OrderItems_Orders] FOREIGN KEY ([OrderId]) REFERENCES [dbo].[Orders] ([Id]);
ALTER TABLE dbo.[OrderItems] WITH CHECK ADD CONSTRAINT [FK_OrderItems_Products] FOREIGN KEY ([ProductCode]) REFERENCES [dbo].[Products] ([Code]);
ALTER TABLE dbo.[Orders] WITH CHECK ADD CONSTRAINT [FK_Orders_Clients] FOREIGN KEY ([ClientId]) REFERENCES [dbo].[Clients] ([Id]);
ALTER TABLE dbo.[Orders] WITH CHECK ADD CONSTRAINT [FK_Orders_Users] FOREIGN KEY ([SellerId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[Orders] WITH CHECK ADD CONSTRAINT [FK_Orders_Sellers] FOREIGN KEY ([SellerCode]) REFERENCES [dbo].[Sellers] ([Code]);
ALTER TABLE dbo.[SalesTrackingAudit] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingAudit_Period] FOREIGN KEY ([PeriodId]) REFERENCES [dbo].[SalesTrackingPeriods] ([Id]);
ALTER TABLE dbo.[SalesTrackingAudit] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingAudit_Actor] FOREIGN KEY ([ActorUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[SalesTrackingEntries] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingEntries_Period] FOREIGN KEY ([PeriodId]) REFERENCES [dbo].[SalesTrackingPeriods] ([Id]);
ALTER TABLE dbo.[SalesTrackingEntries] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingEntries_Seller] FOREIGN KEY ([SellerCode]) REFERENCES [dbo].[Sellers] ([Code]);
ALTER TABLE dbo.[SalesTrackingEntries] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingEntries_UpdatedBy] FOREIGN KEY ([UpdatedByUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[SalesTrackingGroupAudit] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingGroupAudit_Period] FOREIGN KEY ([PeriodId]) REFERENCES [dbo].[SalesTrackingPeriods] ([Id]);
ALTER TABLE dbo.[SalesTrackingGroupAudit] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingGroupAudit_User] FOREIGN KEY ([ActorUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[SalesTrackingGroupCodes] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingGroupCodes_Group] FOREIGN KEY ([GroupId]) REFERENCES [dbo].[SalesTrackingGroups] ([Id]);
ALTER TABLE dbo.[SalesTrackingGroupCodes] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingGroupCodes_Seller] FOREIGN KEY ([SellerCode]) REFERENCES [dbo].[Sellers] ([Code]);
ALTER TABLE dbo.[SalesTrackingGroupCodes] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingGroupCodes_User] FOREIGN KEY ([UpdatedByUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[SalesTrackingGroupEntries] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingGroupEntries_Period] FOREIGN KEY ([PeriodId]) REFERENCES [dbo].[SalesTrackingPeriods] ([Id]);
ALTER TABLE dbo.[SalesTrackingGroupEntries] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingGroupEntries_User] FOREIGN KEY ([UpdatedByUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[SalesTrackingPeriods] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingPeriods_CreatedBy] FOREIGN KEY ([CreatedByUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[SalesTrackingPeriods] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingPeriods_UpdatedBy] FOREIGN KEY ([UpdatedByUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[SalesTrackingPeriods] WITH CHECK ADD CONSTRAINT [FK_SalesTrackingPeriods_ClosedBy] FOREIGN KEY ([ClosedByUserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[UserSellerCodes] WITH CHECK ADD CONSTRAINT [FK_UserSellerCodes_Users] FOREIGN KEY ([UserId]) REFERENCES [dbo].[Users] ([Id]);
ALTER TABLE dbo.[UserSellerCodes] WITH CHECK ADD CONSTRAINT [FK_UserSellerCodes_Sellers] FOREIGN KEY ([SellerCode]) REFERENCES [dbo].[Sellers] ([Code]);
GO

-- Local database collation: SQL_Latin1_General_CP1_CI_AS; compatibility: 160
-- dbo.vw_CommercialEffectiveHistorical
SET ANSI_NULLS ON
SET QUOTED_IDENTIFIER ON
GO

CREATE   VIEW dbo.vw_CommercialEffectiveHistorical AS
SELECT h.* FROM dbo.HistoricalSalesLines h
LEFT JOIN dbo.CommercialHistoricalMovementVersions v ON v.SourceDataset=h.SourceDataset AND v.SourceRow=h.SourceRow
WHERE v.Active=1 OR (v.SourceDataset IS NULL AND NOT EXISTS (
    SELECT 1 FROM dbo.CommercialLegacyHistoricalLinks legacy
    JOIN dbo.CommercialHistoricalMovementVersions replacement ON replacement.MovementKey=legacy.MovementKey AND replacement.Active=1
    WHERE legacy.SourceDataset=h.SourceDataset AND legacy.SourceRow=h.SourceRow
));

GO
-- dbo.vw_HistoricalSalesResolved
SET ANSI_NULLS ON
SET QUOTED_IDENTIFIER ON
GO
CREATE   VIEW dbo.vw_HistoricalSalesResolved AS
WITH UserLinks AS (
 SELECT SellerCode,UserId FROM dbo.UserSellerCodes
 UNION SELECT SellerCode,Id FROM dbo.Users WHERE SellerCode IS NOT NULL
), ActiveUsers AS (
 SELECT l.SellerCode,COUNT_BIG(*) UserCount,MIN(u.Id) UserId FROM UserLinks l JOIN dbo.Users u ON u.Id=l.UserId WHERE u.Active=1 AND u.Role='Seller' GROUP BY l.SellerCode
), CodeMapping AS (
 SELECT s.Code SellerCode,s.Name CatalogDescription,s.Active SellerCodeActive,g.Id GroupId,g.Name GroupName,CASE WHEN au.UserCount=1 THEN au.UserId END UserId,ISNULL(au.UserCount,0) UserCount
 FROM dbo.Sellers s LEFT JOIN dbo.SalesTrackingGroupCodes gc ON gc.SellerCode=s.Code LEFT JOIN dbo.SalesTrackingGroups g ON g.Id=gc.GroupId AND g.Active=1 AND UPPER(LTRIM(RTRIM(g.Name))) IN('RETAIL','OFICINA') LEFT JOIN ActiveUsers au ON au.SellerCode=s.Code
), Resolved AS (
 SELECT h.*,m.CatalogDescription,m.SellerCodeActive,
  CASE WHEN h.SourceYear=2025 AND a.MatchStatus='MATCHED' THEN a.AssignedGroupId ELSE m.GroupId END EffectiveGroupId,
  CASE WHEN h.SourceYear=2025 AND a.MatchStatus='MATCHED' THEN a.AssignedUserId ELSE CASE WHEN m.UserCount=1 THEN m.UserId END END EffectiveUserId,
  CASE WHEN h.SourceYear=2025 AND a.MatchStatus='MATCHED' THEN a.UpdatedSellerName WHEN m.GroupId IS NOT NULL THEN m.GroupName WHEN m.UserCount=1 THEN COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(u.FirstName,' ',u.LastName))),''),u.UserName) END EffectiveSeller,
  m.GroupId CodeGroupId,m.GroupName CodeGroupName,m.UserCount,m.UserId CodeUserId,
  CASE WHEN h.SourceYear=2025 THEN ISNULL(a.MatchStatus,'UNMATCHED') ELSE 'NOT_APPLICABLE' END ClientAttributionStatus
 FROM dbo.vw_CommercialEffectiveHistorical h LEFT JOIN CodeMapping m ON m.SellerCode=h.SellerCode LEFT JOIN dbo.Users u ON u.Id=m.UserId
 LEFT JOIN dbo.HistoricalClientSellerAssignments a ON a.SourceYear=2025 AND h.SourceYear=2025 AND a.ClientCode=h.ClientCode
)
SELECT r.*,r.EffectiveGroupId GroupId,g.Name GroupName,r.EffectiveUserId AssignedUserId,u.UserName AssignedUserName,r.EffectiveSeller CurrentReportSeller,
 CASE WHEN r.SourceYear=2025 AND r.ClientAttributionStatus<>'MATCHED' THEN 'CLIENTE_PENDIENTE'
      WHEN r.EffectiveGroupId IS NOT NULL THEN 'GRUPO' WHEN r.EffectiveUserId IS NOT NULL THEN 'USUARIO'
      WHEN r.CatalogDescription IS NULL THEN 'CODIGO_NO_REGISTRADO' WHEN r.UserCount>1 THEN 'ASIGNACION_AMBIGUA' ELSE 'SIN_ASIGNACION' END AttributionStatus,
 CASE WHEN r.CategoryGroup='ART.LIMPIEZA' THEN N'LIMPIEZA' WHEN r.CategoryGroup='0' THEN N'SIN CLASIFICAR' ELSE r.CategoryGroup END ReportArea,
 r.SellerCode OriginalSellerCode,r.SellerDescription OriginalSellerName,r.EffectiveSeller UpdatedSellerName
FROM Resolved r LEFT JOIN dbo.Users u ON u.Id=r.EffectiveUserId LEFT JOIN dbo.SalesTrackingGroups g ON g.Id=r.EffectiveGroupId;

GO
-- dbo.vw_HistoricalSalesResolvedDocuments
SET ANSI_NULLS ON
SET QUOTED_IDENTIFIER ON
GO

CREATE   VIEW dbo.vw_HistoricalSalesResolvedDocuments AS
SELECT SourceDataset,InvoiceNumber,ClientCode,SellerCode,CAST(SaleAtLocal AS date) SaleDate,ReasonCode,ReasonDescription,AssignedUserId,AssignedUserName,GroupId,GroupName,AttributionStatus,
 MAX(ClientName) ClientName,COUNT_BIG(*) LineCount,SUM(AmountPEN) NetAmountPEN,MAX(OriginalSellerName) OriginalSellerName,MAX(UpdatedSellerName) UpdatedSellerName,MAX(ClientAttributionStatus) ClientAttributionStatus
FROM dbo.vw_HistoricalSalesResolved
GROUP BY SourceDataset,InvoiceNumber,ClientCode,SellerCode,CAST(SaleAtLocal AS date),ReasonCode,ReasonDescription,AssignedUserId,AssignedUserName,GroupId,GroupName,AttributionStatus;

GO
-- dbo.fn_CommercialPortfolio
SET ANSI_NULLS ON
SET QUOTED_IDENTIFIER ON
GO

CREATE   FUNCTION dbo.fn_CommercialPortfolio(@asOf date)
RETURNS TABLE AS RETURN
SELECT c.Id ClientId,c.Code ClientCode,c.Name ClientName,
    CASE WHEN latest.OperationId IS NOT NULL THEN latest.SellerUserId ELSE baseline.UserId END SellerUserId
FROM dbo.Clients c
OUTER APPLY (
    SELECT TOP (1) d.OperationId,d.SellerUserId
    FROM dbo.CommercialPortfolioChanges d
    JOIN dbo.CommercialPortfolioOperations o ON o.Id=d.OperationId
    WHERE d.ClientId=c.Id AND o.EffectiveDate<=@asOf
    ORDER BY o.EffectiveDate DESC,o.Id DESC
) latest
OUTER APPLY (
    SELECT CASE WHEN COUNT(*)=1 THEN MIN(a.AssignedUserId) END UserId
    FROM dbo.HistoricalClientSellerAssignments a
    WHERE a.SourceYear=2025 AND a.ClientCode=c.Code AND a.MatchStatus='MATCHED'
        AND a.AssignedUserId IS NOT NULL AND CONVERT(date,a.UpdatedAt)<=@asOf
) baseline;

GO
-- dbo.fn_CommercialHistorical
SET ANSI_NULLS ON
SET QUOTED_IDENTIFIER ON
GO

CREATE   FUNCTION dbo.fn_CommercialHistorical(@from date,@until date,@asOf date,@original bit,@changes nvarchar(max))
RETURNS TABLE AS RETURN
WITH links AS (
    SELECT SellerCode,MIN(UserId) UserId FROM dbo.UserSellerCodes
    GROUP BY SellerCode HAVING COUNT(DISTINCT UserId)=1
), portfolio AS (
    SELECT p.ClientCode,CASE WHEN a.ClientId IS NULL THEN p.SellerUserId ELSE a.SellerUserId END SellerUserId
    FROM dbo.fn_CommercialPortfolio(@asOf) p
    LEFT JOIN OPENJSON(@changes) WITH(ClientId int '$.clientId',SellerUserId int '$.sellerUserId') a ON a.ClientId=p.ClientId
)
SELECT h.SourceDataset,h.SourceRow,h.SaleAtLocal,h.InvoiceNumber,h.ClientCode,h.ClientName,
    h.ProductCode,h.ProductDescription,h.SellerCode OriginalSellerCode,h.SellerDescription OriginalSellerName,
    h.AmountPEN Amount, area.Category, l.UserId OriginalUserId,
    CASE WHEN area.Category='LICORES' AND channel.Code IS NULL AND @original=0 THEN p.SellerUserId END PortfolioUserId,
    CASE
        WHEN area.Category IN ('ALIMENTOS','LIMPIEZA','AUTOSERVICIOS','OFICINA','OTROS') THEN CONCAT('BRAND:',area.Category)
        WHEN channel.Code IS NOT NULL THEN CONCAT('BRAND:',channel.Code)
        WHEN area.Category<>'LICORES' THEN 'UNCLASSIFIED'
        WHEN @original=0 AND p.SellerUserId IS NOT NULL THEN CONCAT('USER:',p.SellerUserId)
        WHEN l.UserId IS NOT NULL THEN CONCAT('USER:',l.UserId)
        ELSE 'UNASSIGNED'
    END ColumnKey
FROM dbo.vw_CommercialEffectiveHistorical h
LEFT JOIN links l ON l.SellerCode=h.SellerCode
LEFT JOIN portfolio p ON p.ClientCode=h.ClientCode
LEFT JOIN dbo.SalesTrackingGroupCodes gc ON gc.SellerCode=h.SellerCode
LEFT JOIN dbo.SalesTrackingGroups g ON g.Id=gc.GroupId
CROSS APPLY (VALUES (UPPER(TRIM(ISNULL(h.CategoryGroup,''))))) raw(Code)
OUTER APPLY (
    SELECT TOP (1) v.TargetCategory FROM dbo.CommercialClassificationRules v
    WHERE v.SourceCategory=raw.Code AND v.SellerCode=h.SellerCode ORDER BY v.Id DESC
) exactRule
OUTER APPLY (
    SELECT TOP (1) v.TargetCategory FROM dbo.CommercialClassificationRules v
    WHERE v.SourceCategory=raw.Code AND v.SellerCode='' ORDER BY v.Id DESC
) categoryRule
CROSS APPLY (VALUES (COALESCE(exactRule.TargetCategory,categoryRule.TargetCategory,
    CASE raw.Code WHEN 'MENAJE' THEN 'ALIMENTOS' WHEN 'ART.LIMPIEZA' THEN 'LIMPIEZA' ELSE raw.Code END))) area(Category)
CROSS APPLY (VALUES (CASE
    WHEN UPPER(TRIM(g.Name)) IN ('RETAIL','AUTOSERVICIOS') THEN 'AUTOSERVICIOS'
    WHEN UPPER(TRIM(g.Name)) IN ('OFICINA','OTROS') THEN UPPER(TRIM(g.Name))
END)) channel(Code)
WHERE h.SaleAtLocal>=@from AND h.SaleAtLocal<@until;

GO
-- dbo.fn_CommercialMovements
SET ANSI_NULLS ON
SET QUOTED_IDENTIFIER ON
GO

CREATE   FUNCTION dbo.fn_CommercialMovements(@from date,@until date,@asOf date,@original bit)
RETURNS TABLE AS RETURN
WITH links AS (
    SELECT SellerCode,MIN(UserId) UserId FROM dbo.UserSellerCodes
    GROUP BY SellerCode HAVING COUNT(DISTINCT UserId)=1
), delivered AS (
    SELECT o.Id,o.SellerCode,o.ClientId,o.Number,MIN(e.CreatedAt) DeliveredAt
    FROM dbo.Orders o JOIN dbo.OrderFulfillmentEvents e ON e.OrderId=o.Id AND e.Status='Delivered'
    WHERE o.Status='Accepted' AND o.SaleCondition='Sale'
    GROUP BY o.Id,o.SellerCode,o.ClientId,o.Number
), activeOrders AS (
    SELECT d.*,DATEADD(hour,-5,d.DeliveredAt) SaleAtLocal
    FROM delivered d
    WHERE d.DeliveredAt>=DATEADD(hour,5,CONVERT(datetime2,@from))
      AND d.DeliveredAt<DATEADD(hour,5,CONVERT(datetime2,@until))
      AND NOT EXISTS (
          SELECT 1 FROM dbo.OrderInvoices oi JOIN dbo.vw_CommercialEffectiveHistorical h
            ON UPPER(TRIM(h.InvoiceNumber))=UPPER(TRIM(oi.InvoiceNumber))
          WHERE oi.OrderId=d.Id AND oi.Status='Active'
          AND h.SourceYear=YEAR(DATEADD(hour,-5,d.DeliveredAt))
      )
      AND NOT EXISTS (
          SELECT 1 FROM dbo.HistoricalSalesLines h WHERE h.SourceYear=YEAR(DATEADD(hour,-5,d.DeliveredAt))
            AND h.SourceMonth=MONTH(DATEADD(hour,-5,d.DeliveredAt))
            AND NOT EXISTS (SELECT 1 FROM dbo.CommercialHistoricalMovementVersions v
                            WHERE v.SourceDataset=h.SourceDataset AND v.SourceRow=h.SourceRow)
      )
)
SELECT SourceDataset,CONVERT(bigint,SourceRow) SourceRow,SaleAtLocal,InvoiceNumber,ClientCode,ClientName,
    ProductCode,ProductDescription,OriginalSellerCode,OriginalSellerName,Amount,Category,OriginalUserId,PortfolioUserId,ColumnKey
FROM dbo.fn_CommercialHistorical(@from,@until,@asOf,@original,N'[]')
UNION ALL
SELECT 'PEDIDOS',CONVERT(bigint,i.Id),d.SaleAtLocal,d.Number,c.Code,c.Name,i.ProductCode,p.Description,
    d.SellerCode,s.Name,CAST(i.Quantity*i.UnitPrice AS decimal(19,2)),category.Code,l.UserId,
    CASE WHEN category.Code='LICORES' AND channel.Code IS NULL AND @original=0 THEN a.SellerUserId END,
    CASE
      WHEN category.Code IN ('ALIMENTOS','LIMPIEZA','AUTOSERVICIOS','OFICINA','OTROS') THEN CONCAT('BRAND:',category.Code)
      WHEN channel.Code IS NOT NULL THEN CONCAT('BRAND:',channel.Code)
      WHEN category.Code='LICORES' AND @original=0 AND a.SellerUserId IS NOT NULL THEN CONCAT('USER:',a.SellerUserId)
      WHEN l.UserId IS NOT NULL THEN CONCAT('USER:',l.UserId)
      ELSE 'UNASSIGNED'
    END
FROM activeOrders d JOIN dbo.Clients c ON c.Id=d.ClientId JOIN dbo.OrderItems i ON i.OrderId=d.Id
JOIN dbo.Products p ON p.Code=i.ProductCode LEFT JOIN links l ON l.SellerCode=d.SellerCode
LEFT JOIN dbo.Sellers s ON s.Code=d.SellerCode
LEFT JOIN dbo.fn_CommercialPortfolio(@asOf) a ON a.ClientId=d.ClientId
LEFT JOIN dbo.SalesTrackingGroupCodes gc ON gc.SellerCode=d.SellerCode
LEFT JOIN dbo.SalesTrackingGroups g ON g.Id=gc.GroupId
CROSS APPLY (VALUES (UPPER(TRIM(COALESCE(NULLIF(p.Brand,''),p.Family,''))))) raw(Code)
OUTER APPLY (
    SELECT TOP (1) v.TargetCategory FROM dbo.CommercialClassificationRules v
    WHERE v.SourceCategory=raw.Code AND v.SellerCode=d.SellerCode ORDER BY v.Id DESC
) exactRule
OUTER APPLY (
    SELECT TOP (1) v.TargetCategory FROM dbo.CommercialClassificationRules v
    WHERE v.SourceCategory=raw.Code AND v.SellerCode='' ORDER BY v.Id DESC
) generalRule
CROSS APPLY (VALUES (COALESCE(exactRule.TargetCategory,generalRule.TargetCategory,
    CASE raw.Code WHEN 'MENAJE' THEN 'ALIMENTOS' WHEN 'ART.LIMPIEZA' THEN 'LIMPIEZA' ELSE raw.Code END))) category(Code)
CROSS APPLY (VALUES (CASE
    WHEN UPPER(TRIM(g.Name)) IN ('RETAIL','AUTOSERVICIOS') THEN 'AUTOSERVICIOS'
    WHEN UPPER(TRIM(g.Name)) IN ('OFICINA','OTROS') THEN UPPER(TRIM(g.Name))
END)) channel(Code);

GO
-- dbo.tr_CommercialPortfolio_ProtectSeller
SET ANSI_NULLS ON
SET QUOTED_IDENTIFIER ON
GO

CREATE   TRIGGER dbo.tr_CommercialPortfolio_ProtectSeller
ON dbo.Users AFTER UPDATE AS
BEGIN
    SET NOCOUNT ON;
    IF NOT (UPDATE(Active) OR UPDATE(Role)) RETURN;
    DECLARE @today date=CONVERT(date,DATEADD(hour,-5,SYSUTCDATETIME()));
    IF EXISTS (
        SELECT 1 FROM deleted d JOIN inserted i ON i.Id=d.Id
        WHERE d.Role='Seller' AND d.Active=1 AND (i.Active=0 OR i.Role<>'Seller')
        AND (
          EXISTS(SELECT 1 FROM dbo.fn_CommercialPortfolio(@today) p WHERE p.SellerUserId=i.Id)
          OR EXISTS(SELECT 1 FROM dbo.CommercialPortfolioChanges x
                    JOIN dbo.CommercialPortfolioOperations o ON o.Id=x.OperationId
                    WHERE x.SellerUserId=i.Id AND o.EffectiveDate>@today)
        )
    )
        THROW 50140,N'Redistribuye la cartera vigente y las asignaciones programadas antes de desactivar al vendedor.',1;
END;

GO
