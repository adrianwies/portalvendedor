IF OBJECT_ID('dbo.CommercialTrackingLayoutVersions','U') IS NULL
BEGIN
    CREATE TABLE dbo.CommercialTrackingLayoutVersions(
        Id int IDENTITY PRIMARY KEY,
        LayoutJson nvarchar(max) NOT NULL CHECK(ISJSON(LayoutJson)=1),
        ChangedByUserId int NOT NULL REFERENCES dbo.Users(Id),
        ChangedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
    );
END;

-- Derive the initial selection from the existing batch classification, when present.
-- Later revisions supersede these preferences without changing the source attribution.
IF OBJECT_ID('dbo.CommercialHistoricalBatchAttribution','U') IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM dbo.CommercialTrackingLayoutVersions)
BEGIN
    EXEC sys.sp_executesql N'
        declare @actor int=(select min(Id) from dbo.Users where Role=''Admin'' and Active=1);
        declare @json nvarchar(max)=(
            select u.Id userId,convert(bit,1) inOthers,row_number() over(order by u.UserName,u.Id)-1 position
            from dbo.Users u
            where u.Role=''Seller'' and exists(
                select 1 from dbo.CommercialHistoricalBatchAttribution a
                join dbo.HistoricalSalesLines h on h.SourceDataset=a.SourceDataset and h.SourceRow=a.SourceRow
                join dbo.UserSellerCodes sc on sc.SellerCode=h.SellerCode
                where a.FixedColumnKey=''BRAND:OTROS'' and a.ApplyFixedInOriginal=1 and sc.UserId=u.Id
                  and not exists(select 1 from dbo.UserSellerCodes other where other.SellerCode=sc.SellerCode and other.UserId<>sc.UserId)
            ) for json path);
        if @actor is not null and @json<>N''[]''
            insert dbo.CommercialTrackingLayoutVersions(LayoutJson,ChangedByUserId) values(@json,@actor);';
END;
