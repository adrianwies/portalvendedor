:setvar DatabaseName "LCGroup"
:setvar AppPoolIdentity "IIS APPPOOL\LCGroup-API"

SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @DatabaseName sysname=N'$(DatabaseName)';
DECLARE @AppPoolIdentity sysname=N'$(AppPoolIdentity)';
DECLARE @Sql nvarchar(max);

IF NULLIF(LTRIM(RTRIM(@DatabaseName)),N'') IS NULL
    THROW 51070,'DatabaseName no puede estar vacío.',1;
IF NULLIF(LTRIM(RTRIM(@AppPoolIdentity)),N'') IS NULL
    THROW 51071,'AppPoolIdentity no puede estar vacío.',1;
IF DB_ID(@DatabaseName) IS NULL
    THROW 51072,'No existe la base indicada por DatabaseName.',1;
IF @AppPoolIdentity NOT LIKE N'IIS APPPOOL\%'
    THROW 51073,'AppPoolIdentity debe ser una identidad virtual de IIS APPPOOL.',1;

BEGIN TRY
    BEGIN TRANSACTION;

    IF SUSER_ID(@AppPoolIdentity) IS NULL
    BEGIN
        SET @Sql=N'CREATE LOGIN '+QUOTENAME(@AppPoolIdentity)+N' FROM WINDOWS;';
        EXEC sys.sp_executesql @Sql;
    END
    ELSE IF NOT EXISTS
    (
        SELECT 1
        FROM sys.server_principals
        WHERE name=@AppPoolIdentity
          AND type=N'U'
    )
        THROW 51074,'Ya existe un principal con ese nombre, pero no es un login de Windows.',1;

    SET @Sql=N'USE '+QUOTENAME(@DatabaseName)+N';
DECLARE @Identity sysname=@IdentityParameter;
DECLARE @IdentityId int=DATABASE_PRINCIPAL_ID(@Identity);
DECLARE @LoginSid varbinary(85)=SUSER_SID(@Identity);
DECLARE @Statement nvarchar(max);

IF @IdentityId IS NULL
BEGIN
    SET @Statement=N''CREATE USER ''+QUOTENAME(@Identity)+N'' FOR LOGIN ''+QUOTENAME(@Identity)+N'';'';
    EXEC sys.sp_executesql @Statement;
    SET @IdentityId=DATABASE_PRINCIPAL_ID(@Identity);
END
ELSE IF NOT EXISTS
(
    SELECT 1
    FROM sys.database_principals
    WHERE principal_id=@IdentityId
      AND type=N''U''
      AND sid=@LoginSid
)
    THROW 51075,''El usuario existente no corresponde al login de Windows indicado.'',1;

IF IS_ROLEMEMBER(N''db_datareader'',@Identity)<>1
BEGIN
    SET @Statement=N''ALTER ROLE db_datareader ADD MEMBER ''+QUOTENAME(@Identity)+N'';'';
    EXEC sys.sp_executesql @Statement;
END;

IF IS_ROLEMEMBER(N''db_datawriter'',@Identity)<>1
BEGIN
    SET @Statement=N''ALTER ROLE db_datawriter ADD MEMBER ''+QUOTENAME(@Identity)+N'';'';
    EXEC sys.sp_executesql @Statement;
END;

IF NOT EXISTS
(
    SELECT 1
    FROM sys.database_permissions
    WHERE grantee_principal_id=@IdentityId
      AND class=0
      AND permission_name=N''CONNECT''
      AND state IN(N''G'',N''W'')
)
BEGIN
    SET @Statement=N''GRANT CONNECT TO ''+QUOTENAME(@Identity)+N'';'';
    EXEC sys.sp_executesql @Statement;
END;';

    EXEC sys.sp_executesql
        @Sql,
        N'@IdentityParameter sysname',
        @IdentityParameter=@AppPoolIdentity;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;

SELECT
    @DatabaseName AS DatabaseName,
    @AppPoolIdentity AS AppPoolIdentity,
    N'db_datareader, db_datawriter, CONNECT' AS GrantedAccess;
