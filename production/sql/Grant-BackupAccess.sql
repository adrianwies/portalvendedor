:setvar DatabaseName "LCGroup"
:setvar BackupIdentity "SERVIDOR-SQL\LCGroupBackup"
USE [master];
IF SUSER_ID(N'$(BackupIdentity)') IS NULL CREATE LOGIN [$(BackupIdentity)] FROM WINDOWS;
GO
USE [$(DatabaseName)];
IF USER_ID(N'$(BackupIdentity)') IS NULL CREATE USER [$(BackupIdentity)] FOR LOGIN [$(BackupIdentity)];
ALTER ROLE [db_backupoperator] ADD MEMBER [$(BackupIdentity)];
GRANT CONNECT TO [$(BackupIdentity)];
GO
