SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.HistoricalClientSellerAssignments',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.HistoricalClientSellerAssignments(
  SourceYear smallint NOT NULL,
  ClientKey nvarchar(400) NOT NULL,
  ClientCode varchar(30) NULL,
  ClientName nvarchar(360) NOT NULL,
  ClientNameNormalized nvarchar(360) NOT NULL,
  OriginalSellerCode varchar(30) NULL,
  OriginalSellerName nvarchar(360) NULL,
  UpdatedSellerName nvarchar(160) NULL,
  AssignedUserId int NULL,
  AssignedGroupId int NULL,
  MatchStatus varchar(30) NOT NULL,
  ImportBatchId uniqueidentifier NOT NULL,
  UpdatedByUserId int NOT NULL,
  UpdatedAt datetime2(0) NOT NULL CONSTRAINT DF_HistoricalClientSellerAssignments_UpdatedAt DEFAULT SYSUTCDATETIME(),
  CONSTRAINT PK_HistoricalClientSellerAssignments PRIMARY KEY(SourceYear,ClientKey),
  CONSTRAINT CK_HistoricalClientSellerAssignments_Year CHECK(SourceYear=2025),
  CONSTRAINT CK_HistoricalClientSellerAssignments_Status CHECK(MatchStatus IN('MATCHED','UNMATCHED','AMBIGUOUS','SELLER_NOT_FOUND')),
  CONSTRAINT CK_HistoricalClientSellerAssignments_Target CHECK(NOT(AssignedUserId IS NOT NULL AND AssignedGroupId IS NOT NULL)),
  CONSTRAINT FK_HistoricalClientSellerAssignments_User FOREIGN KEY(AssignedUserId) REFERENCES dbo.Users(Id),
  CONSTRAINT FK_HistoricalClientSellerAssignments_Group FOREIGN KEY(AssignedGroupId) REFERENCES dbo.SalesTrackingGroups(Id),
  CONSTRAINT FK_HistoricalClientSellerAssignments_UpdatedBy FOREIGN KEY(UpdatedByUserId) REFERENCES dbo.Users(Id)
 );
 CREATE INDEX IX_HistoricalClientSellerAssignments_ClientCode ON dbo.HistoricalClientSellerAssignments(SourceYear,ClientCode) WHERE ClientCode IS NOT NULL;
 CREATE INDEX IX_HistoricalClientSellerAssignments_Status ON dbo.HistoricalClientSellerAssignments(SourceYear,MatchStatus);
END;

IF OBJECT_ID(N'dbo.HistoricalClientAttributionImports',N'U') IS NULL
BEGIN
 CREATE TABLE dbo.HistoricalClientAttributionImports(
  Id uniqueidentifier NOT NULL CONSTRAINT PK_HistoricalClientAttributionImports PRIMARY KEY,
  SourceYear smallint NOT NULL,
  FileName nvarchar(260) NOT NULL,
  FileHash char(64) NOT NULL,
  DistributionRows int NOT NULL,
  MatchedClients int NOT NULL,
  PendingClients int NOT NULL,
  AmbiguousClients int NOT NULL,
  OriginalTotal decimal(19,2) NOT NULL,
  UpdatedTotal decimal(19,2) NOT NULL,
  AppliedByUserId int NOT NULL,
  AppliedAt datetime2(0) NOT NULL CONSTRAINT DF_HistoricalClientAttributionImports_AppliedAt DEFAULT SYSUTCDATETIME(),
  CONSTRAINT CK_HistoricalClientAttributionImports_Year CHECK(SourceYear=2025),
  CONSTRAINT FK_HistoricalClientAttributionImports_User FOREIGN KEY(AppliedByUserId) REFERENCES dbo.Users(Id)
 );
 CREATE UNIQUE INDEX UX_HistoricalClientAttributionImports_Hash ON dbo.HistoricalClientAttributionImports(SourceYear,FileHash);
END;

COMMIT TRANSACTION;
PRINT N'Estructura de atribución histórica 2025 creada o verificada.';
GO

CREATE OR ALTER VIEW dbo.vw_HistoricalSalesResolved AS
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
 FROM dbo.HistoricalSalesLines h LEFT JOIN CodeMapping m ON m.SellerCode=h.SellerCode LEFT JOIN dbo.Users u ON u.Id=m.UserId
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

CREATE OR ALTER VIEW dbo.vw_HistoricalSalesResolvedDocuments AS
SELECT SourceDataset,InvoiceNumber,ClientCode,SellerCode,CAST(SaleAtLocal AS date) SaleDate,ReasonCode,ReasonDescription,AssignedUserId,AssignedUserName,GroupId,GroupName,AttributionStatus,
 MAX(ClientName) ClientName,COUNT_BIG(*) LineCount,SUM(AmountPEN) NetAmountPEN,MAX(OriginalSellerName) OriginalSellerName,MAX(UpdatedSellerName) UpdatedSellerName,MAX(ClientAttributionStatus) ClientAttributionStatus
FROM dbo.vw_HistoricalSalesResolved
GROUP BY SourceDataset,InvoiceNumber,ClientCode,SellerCode,CAST(SaleAtLocal AS date),ReasonCode,ReasonDescription,AssignedUserId,AssignedUserName,GroupId,GroupName,AttributionStatus;
GO
