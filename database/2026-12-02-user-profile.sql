SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;

IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
    THROW 50000, 'No existe dbo.Users. Ejecute primero el esquema base.', 1;

/* No se corrigen ni eliminan duplicados automáticamente. */
IF EXISTS (SELECT UPPER(LTRIM(RTRIM(UserName))) FROM dbo.Users GROUP BY UPPER(LTRIM(RTRIM(UserName))) HAVING COUNT(*) > 1)
BEGIN
    SELECT UPPER(LTRIM(RTRIM(UserName))) AS NormalizedUserName, COUNT(*) AS DuplicateCount,
           STRING_AGG(CONVERT(varchar(20), Id), ',') AS UserIds
    FROM dbo.Users GROUP BY UPPER(LTRIM(RTRIM(UserName))) HAVING COUNT(*) > 1;
    THROW 50001, 'Existen nombres de usuario duplicados ignorando mayúsculas y espacios. Revise el resultado antes de continuar.', 1;
END;

IF COL_LENGTH(N'dbo.Users', N'FirstName') IS NULL ALTER TABLE dbo.Users ADD FirstName nvarchar(100) NULL;
IF COL_LENGTH(N'dbo.Users', N'LastName') IS NULL ALTER TABLE dbo.Users ADD LastName nvarchar(100) NULL;
IF COL_LENGTH(N'dbo.Users', N'Email') IS NULL ALTER TABLE dbo.Users ADD Email nvarchar(180) NULL;
IF COL_LENGTH(N'dbo.Users', N'Phone') IS NULL ALTER TABLE dbo.Users ADD Phone nvarchar(40) NULL;
IF COL_LENGTH(N'dbo.Users', N'CreatedAt') IS NULL ALTER TABLE dbo.Users ADD CreatedAt datetime2(0) NULL;

EXEC(N'UPDATE dbo.Users SET CreatedAt=SYSUTCDATETIME() WHERE CreatedAt IS NULL;');
IF NOT EXISTS (SELECT 1 FROM sys.default_constraints WHERE parent_object_id=OBJECT_ID(N'dbo.Users') AND name=N'DF_Users_CreatedAt')
    ALTER TABLE dbo.Users ADD CONSTRAINT DF_Users_CreatedAt DEFAULT SYSUTCDATETIME() FOR CreatedAt;
EXEC(N'ALTER TABLE dbo.Users ALTER COLUMN CreatedAt datetime2(0) NOT NULL;');

IF COL_LENGTH(N'dbo.Users', N'NormalizedUserName') IS NULL
    EXEC(N'ALTER TABLE dbo.Users ADD NormalizedUserName AS UPPER(LTRIM(RTRIM(UserName))) PERSISTED;');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.Users') AND name=N'UX_Users_NormalizedUserName')
    EXEC(N'CREATE UNIQUE INDEX UX_Users_NormalizedUserName ON dbo.Users(NormalizedUserName);');
