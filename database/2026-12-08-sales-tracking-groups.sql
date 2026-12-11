SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.SalesTrackingGroups',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.SalesTrackingGroups(
  Id int IDENTITY CONSTRAINT PK_SalesTrackingGroups PRIMARY KEY,
  Name nvarchar(120) NOT NULL,GroupType varchar(12) NOT NULL CONSTRAINT DF_SalesTrackingGroups_Type DEFAULT('Seller'),Active bit NOT NULL CONSTRAINT DF_SalesTrackingGroups_Active DEFAULT(1),
  CreatedAt datetime2(0) NOT NULL CONSTRAINT DF_SalesTrackingGroups_CreatedAt DEFAULT SYSUTCDATETIME(),UpdatedAt datetime2(0) NOT NULL CONSTRAINT DF_SalesTrackingGroups_UpdatedAt DEFAULT SYSUTCDATETIME(),
  CONSTRAINT CK_SalesTrackingGroups_Type CHECK(GroupType IN('Seller','Retail')),CONSTRAINT UQ_SalesTrackingGroups_Name UNIQUE(Name)
 );
END;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.SalesTrackingGroups') AND name=N'UX_SalesTrackingGroups_Retail') DROP INDEX UX_SalesTrackingGroups_Retail ON dbo.SalesTrackingGroups;
CREATE UNIQUE INDEX UX_SalesTrackingGroups_Retail ON dbo.SalesTrackingGroups(GroupType) WHERE GroupType='Retail' AND Active=1;
IF OBJECT_ID(N'dbo.SalesTrackingGroupCodes',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.SalesTrackingGroupCodes(GroupId int NOT NULL CONSTRAINT FK_SalesTrackingGroupCodes_Group REFERENCES dbo.SalesTrackingGroups(Id),SellerCode varchar(30) NOT NULL CONSTRAINT FK_SalesTrackingGroupCodes_Seller REFERENCES dbo.Sellers(Code),UpdatedByUserId int NOT NULL CONSTRAINT FK_SalesTrackingGroupCodes_User REFERENCES dbo.Users(Id),UpdatedAt datetime2(0) NOT NULL CONSTRAINT DF_SalesTrackingGroupCodes_UpdatedAt DEFAULT SYSUTCDATETIME(),CONSTRAINT PK_SalesTrackingGroupCodes PRIMARY KEY(SellerCode));
 CREATE INDEX IX_SalesTrackingGroupCodes_Group ON dbo.SalesTrackingGroupCodes(GroupId);
END;
IF OBJECT_ID(N'dbo.SalesTrackingGroupEntries',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.SalesTrackingGroupEntries(
  Id bigint IDENTITY CONSTRAINT PK_SalesTrackingGroupEntries PRIMARY KEY,PeriodId int NOT NULL CONSTRAINT FK_SalesTrackingGroupEntries_Period REFERENCES dbo.SalesTrackingPeriods(Id),ColumnKey varchar(40) NOT NULL,
  Quota decimal(18,2) NOT NULL CONSTRAINT DF_SalesTrackingGroupEntries_Quota DEFAULT(0),Confirmed decimal(18,2) NOT NULL CONSTRAINT DF_SalesTrackingGroupEntries_Confirmed DEFAULT(0),Opportunity decimal(18,2) NOT NULL CONSTRAINT DF_SalesTrackingGroupEntries_Opportunity DEFAULT(0),NoOrders decimal(18,2) NOT NULL CONSTRAINT DF_SalesTrackingGroupEntries_NoOrders DEFAULT(0),
  UpdatedByUserId int NOT NULL CONSTRAINT FK_SalesTrackingGroupEntries_User REFERENCES dbo.Users(Id),UpdatedAt datetime2(0) NOT NULL CONSTRAINT DF_SalesTrackingGroupEntries_UpdatedAt DEFAULT SYSUTCDATETIME(),RowVersion rowversion,
  CONSTRAINT UQ_SalesTrackingGroupEntries_PeriodColumn UNIQUE(PeriodId,ColumnKey),CONSTRAINT CK_SalesTrackingGroupEntries_Amounts CHECK(Quota>=0 AND Confirmed>=0 AND Opportunity>=0 AND NoOrders>=0)
 );
END;
IF OBJECT_ID(N'dbo.SalesTrackingGroupAudit',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.SalesTrackingGroupAudit(Id bigint IDENTITY CONSTRAINT PK_SalesTrackingGroupAudit PRIMARY KEY,PeriodId int NOT NULL CONSTRAINT FK_SalesTrackingGroupAudit_Period REFERENCES dbo.SalesTrackingPeriods(Id),ColumnKey varchar(40) NULL,Action varchar(20) NOT NULL,Quota decimal(18,2) NULL,Confirmed decimal(18,2) NULL,Opportunity decimal(18,2) NULL,NoOrders decimal(18,2) NULL,CutoffDate date NOT NULL,ActorUserId int NOT NULL CONSTRAINT FK_SalesTrackingGroupAudit_User REFERENCES dbo.Users(Id),CreatedAt datetime2(0) NOT NULL CONSTRAINT DF_SalesTrackingGroupAudit_CreatedAt DEFAULT SYSUTCDATETIME());
 CREATE INDEX IX_SalesTrackingGroupAudit_Column ON dbo.SalesTrackingGroupAudit(PeriodId,ColumnKey,CreatedAt DESC);
END;
-- La primera migración agrupa por nombre existente; Administración puede reasignar después.
DECLARE @admin int=(SELECT TOP 1 Id FROM dbo.Users WHERE Role='Admin' ORDER BY Id);
IF @admin IS NOT NULL AND COL_LENGTH('dbo.SalesTrackingGroups','SellerUserId') IS NULL
BEGIN
 INSERT dbo.SalesTrackingGroups(Name,GroupType)
 SELECT LEFT(LTRIM(RTRIM(u.UserName)),120),'Seller' FROM dbo.Users u WHERE u.Role='Seller' AND u.Active=1 AND EXISTS(SELECT 1 FROM dbo.UserSellerCodes us WHERE us.UserId=u.Id) AND NOT EXISTS(SELECT 1 FROM dbo.SalesTrackingGroups g WHERE g.Name=LEFT(LTRIM(RTRIM(u.UserName)),120));
 INSERT dbo.SalesTrackingGroupCodes(GroupId,SellerCode,UpdatedByUserId)
 SELECT g.Id,us.SellerCode,@admin FROM dbo.UserSellerCodes us JOIN dbo.Users u ON u.Id=us.UserId AND u.Role='Seller' AND u.Active=1 JOIN dbo.SalesTrackingGroups g ON g.Name=LEFT(LTRIM(RTRIM(u.UserName)),120) WHERE NOT EXISTS(SELECT 1 FROM dbo.SalesTrackingGroupCodes x WHERE x.SellerCode=us.SellerCode) AND u.Id=(SELECT MIN(u2.Id) FROM dbo.UserSellerCodes us2 JOIN dbo.Users u2 ON u2.Id=us2.UserId AND u2.Role='Seller' AND u2.Active=1 WHERE us2.SellerCode=us.SellerCode);
 INSERT dbo.SalesTrackingGroupEntries(PeriodId,ColumnKey,Quota,Confirmed,Opportunity,NoOrders,UpdatedByUserId,UpdatedAt)
 SELECT e.PeriodId,CONCAT('GROUP:',gc.GroupId),SUM(e.Quota),SUM(e.Confirmed),SUM(e.Opportunity),SUM(e.NoOrders),MAX(e.UpdatedByUserId),MAX(e.UpdatedAt)
 FROM dbo.SalesTrackingEntries e JOIN dbo.SalesTrackingGroupCodes gc ON gc.SellerCode=e.SellerCode
 WHERE NOT EXISTS(SELECT 1 FROM dbo.SalesTrackingGroupEntries n WHERE n.PeriodId=e.PeriodId AND n.ColumnKey=CONCAT('GROUP:',gc.GroupId)) GROUP BY e.PeriodId,gc.GroupId;
END;
COMMIT;
