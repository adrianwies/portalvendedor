SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.SalesTrackingPeriods',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.SalesTrackingPeriods(
  Id int IDENTITY CONSTRAINT PK_SalesTrackingPeriods PRIMARY KEY,Year smallint NOT NULL,Month tinyint NOT NULL,CutoffDate date NOT NULL,Status varchar(12) NOT NULL CONSTRAINT DF_SalesTrackingPeriods_Status DEFAULT('Open'),
  CreatedByUserId int NOT NULL CONSTRAINT FK_SalesTrackingPeriods_CreatedBy REFERENCES dbo.Users(Id),CreatedAt datetime2(0) NOT NULL CONSTRAINT DF_SalesTrackingPeriods_CreatedAt DEFAULT SYSUTCDATETIME(),
  UpdatedByUserId int NOT NULL CONSTRAINT FK_SalesTrackingPeriods_UpdatedBy REFERENCES dbo.Users(Id),UpdatedAt datetime2(0) NOT NULL CONSTRAINT DF_SalesTrackingPeriods_UpdatedAt DEFAULT SYSUTCDATETIME(),ClosedByUserId int NULL CONSTRAINT FK_SalesTrackingPeriods_ClosedBy REFERENCES dbo.Users(Id),ClosedAt datetime2(0) NULL,
  CONSTRAINT UQ_SalesTrackingPeriods_Period UNIQUE(Year,Month),CONSTRAINT CK_SalesTrackingPeriods_Month CHECK(Month BETWEEN 1 AND 12),CONSTRAINT CK_SalesTrackingPeriods_Status CHECK(Status IN('Open','Closed'))
 );
END;
IF OBJECT_ID(N'dbo.SalesTrackingEntries',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.SalesTrackingEntries(
  Id bigint IDENTITY CONSTRAINT PK_SalesTrackingEntries PRIMARY KEY,PeriodId int NOT NULL CONSTRAINT FK_SalesTrackingEntries_Period REFERENCES dbo.SalesTrackingPeriods(Id),SellerCode varchar(30) NOT NULL CONSTRAINT FK_SalesTrackingEntries_Seller REFERENCES dbo.Sellers(Code),
  Quota decimal(18,2) NOT NULL CONSTRAINT DF_SalesTrackingEntries_Quota DEFAULT(0),Confirmed decimal(18,2) NOT NULL CONSTRAINT DF_SalesTrackingEntries_Confirmed DEFAULT(0),Opportunity decimal(18,2) NOT NULL CONSTRAINT DF_SalesTrackingEntries_Opportunity DEFAULT(0),NoOrders decimal(18,2) NOT NULL CONSTRAINT DF_SalesTrackingEntries_NoOrders DEFAULT(0),
  UpdatedByUserId int NOT NULL CONSTRAINT FK_SalesTrackingEntries_UpdatedBy REFERENCES dbo.Users(Id),UpdatedAt datetime2(0) NOT NULL CONSTRAINT DF_SalesTrackingEntries_UpdatedAt DEFAULT SYSUTCDATETIME(),RowVersion rowversion,
  CONSTRAINT UQ_SalesTrackingEntries_PeriodSeller UNIQUE(PeriodId,SellerCode),CONSTRAINT CK_SalesTrackingEntries_Amounts CHECK(Quota>=0 AND Confirmed>=0 AND Opportunity>=0 AND NoOrders>=0)
 );
 CREATE INDEX IX_SalesTrackingEntries_SellerPeriod ON dbo.SalesTrackingEntries(SellerCode,PeriodId);
END;
IF OBJECT_ID(N'dbo.SalesTrackingAudit',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.SalesTrackingAudit(
  Id bigint IDENTITY CONSTRAINT PK_SalesTrackingAudit PRIMARY KEY,PeriodId int NOT NULL CONSTRAINT FK_SalesTrackingAudit_Period REFERENCES dbo.SalesTrackingPeriods(Id),SellerCode varchar(30) NULL,Action varchar(20) NOT NULL,
  Quota decimal(18,2) NULL,Confirmed decimal(18,2) NULL,Opportunity decimal(18,2) NULL,NoOrders decimal(18,2) NULL,CutoffDate date NOT NULL,ActorUserId int NOT NULL CONSTRAINT FK_SalesTrackingAudit_Actor REFERENCES dbo.Users(Id),CreatedAt datetime2(0) NOT NULL CONSTRAINT DF_SalesTrackingAudit_CreatedAt DEFAULT SYSUTCDATETIME()
 );
 CREATE INDEX IX_SalesTrackingAudit_PeriodSeller ON dbo.SalesTrackingAudit(PeriodId,SellerCode,CreatedAt DESC);
END;
COMMIT;
