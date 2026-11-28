:setvar DatabaseName "LCGroup"
USE [master];
IF CAST(SERVERPROPERTY('Edition') AS nvarchar(128)) NOT LIKE N'%Express%'
    PRINT N'ADVERTENCIA: la instancia no informa edición Express.';
IF DB_ID(N'$(DatabaseName)') IS NULL
    THROW 51000,'La base LCGroup no existe. Créela conscientemente en SSMS antes de continuar.',1;
ALTER DATABASE [$(DatabaseName)] SET RECOVERY FULL;
ALTER DATABASE [$(DatabaseName)] SET PAGE_VERIFY CHECKSUM;
ALTER DATABASE [$(DatabaseName)] SET AUTO_CLOSE OFF;
ALTER DATABASE [$(DatabaseName)] SET AUTO_SHRINK OFF;
GO
