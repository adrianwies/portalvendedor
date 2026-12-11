SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
-- Repara únicamente la inicialización defectuosa anterior; no toca una configuración ya utilizada.
IF COL_LENGTH('dbo.SalesTrackingGroups','SellerUserId') IS NULL
 AND (SELECT COUNT(*) FROM dbo.SalesTrackingGroups WHERE Active=1)>20 AND NOT EXISTS(SELECT 1 FROM dbo.SalesTrackingGroupAudit)
BEGIN
 DELETE dbo.SalesTrackingGroupEntries;
 DELETE dbo.SalesTrackingGroupCodes;
 DELETE dbo.SalesTrackingGroups;
 DBCC CHECKIDENT('dbo.SalesTrackingGroups',RESEED,0) WITH NO_INFOMSGS;
 DECLARE @admin int=(SELECT TOP 1 Id FROM dbo.Users WHERE Role='Admin' ORDER BY Id);
 INSERT dbo.SalesTrackingGroups(Name,GroupType)
 SELECT LEFT(LTRIM(RTRIM(u.UserName)),120),'Seller' FROM dbo.Users u WHERE u.Role='Seller' AND u.Active=1 AND EXISTS(SELECT 1 FROM dbo.UserSellerCodes us WHERE us.UserId=u.Id);
 INSERT dbo.SalesTrackingGroupCodes(GroupId,SellerCode,UpdatedByUserId)
 SELECT g.Id,us.SellerCode,@admin FROM dbo.UserSellerCodes us JOIN dbo.Users u ON u.Id=us.UserId AND u.Role='Seller' AND u.Active=1 JOIN dbo.SalesTrackingGroups g ON g.Name=LEFT(LTRIM(RTRIM(u.UserName)),120)
 WHERE u.Id=(SELECT MIN(u2.Id) FROM dbo.UserSellerCodes us2 JOIN dbo.Users u2 ON u2.Id=us2.UserId AND u2.Role='Seller' AND u2.Active=1 WHERE us2.SellerCode=us.SellerCode);
 INSERT dbo.SalesTrackingGroupEntries(PeriodId,ColumnKey,Quota,Confirmed,Opportunity,NoOrders,UpdatedByUserId,UpdatedAt)
 SELECT e.PeriodId,CONCAT('GROUP:',gc.GroupId),SUM(e.Quota),SUM(e.Confirmed),SUM(e.Opportunity),SUM(e.NoOrders),MAX(e.UpdatedByUserId),MAX(e.UpdatedAt)
 FROM dbo.SalesTrackingEntries e JOIN dbo.SalesTrackingGroupCodes gc ON gc.SellerCode=e.SellerCode GROUP BY e.PeriodId,gc.GroupId;
END;
COMMIT;
