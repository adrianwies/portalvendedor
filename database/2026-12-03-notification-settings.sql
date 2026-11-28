SET NOCOUNT ON;
SET XACT_ABORT ON;

IF COL_LENGTH('dbo.NotificationPreferences', 'AppEnabled') IS NULL
BEGIN
    EXEC('ALTER TABLE dbo.NotificationPreferences ADD AppEnabled bit NOT NULL CONSTRAINT DF_NotificationPreferences_AppEnabled DEFAULT(1) WITH VALUES;');
    EXEC('UPDATE dbo.NotificationPreferences SET AppEnabled=Enabled;');
END;
IF COL_LENGTH('dbo.NotificationPreferences', 'DeviceEnabled') IS NULL
BEGIN
    EXEC('ALTER TABLE dbo.NotificationPreferences ADD DeviceEnabled bit NOT NULL CONSTRAINT DF_NotificationPreferences_DeviceEnabled DEFAULT(1) WITH VALUES;');
    EXEC('UPDATE dbo.NotificationPreferences SET DeviceEnabled=Enabled;');
END;

IF OBJECT_ID('dbo.NotificationUserSettings', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.NotificationUserSettings
    (
        UserId int NOT NULL CONSTRAINT PK_NotificationUserSettings PRIMARY KEY,
        AppChannelEnabled bit NOT NULL CONSTRAINT DF_NotificationUserSettings_App DEFAULT(1),
        DeviceChannelEnabled bit NOT NULL CONSTRAINT DF_NotificationUserSettings_Device DEFAULT(1),
        SoundEnabled bit NOT NULL CONSTRAINT DF_NotificationUserSettings_Sound DEFAULT(1),
        DoNotDisturb bit NOT NULL CONSTRAINT DF_NotificationUserSettings_Dnd DEFAULT(0),
        QuietFrom time(0) NOT NULL CONSTRAINT DF_NotificationUserSettings_From DEFAULT('22:00'),
        QuietUntil time(0) NOT NULL CONSTRAINT DF_NotificationUserSettings_Until DEFAULT('07:00'),
        QuietDays varchar(20) NOT NULL CONSTRAINT DF_NotificationUserSettings_Days DEFAULT('1,2,3,4,5,6,7'),
        ShowDetailsOnLock bit NOT NULL CONSTRAINT DF_NotificationUserSettings_Details DEFAULT(0),
        ContinueAfterLogout bit NOT NULL CONSTRAINT DF_NotificationUserSettings_Logout DEFAULT(1),
        TimeZoneId varchar(64) NOT NULL CONSTRAINT DF_NotificationUserSettings_TimeZone DEFAULT('America/Lima'),
        UpdatedAt datetime2 NOT NULL CONSTRAINT DF_NotificationUserSettings_Updated DEFAULT(sysutcdatetime()),
        CONSTRAINT FK_NotificationUserSettings_Users FOREIGN KEY(UserId) REFERENCES dbo.Users(Id),
        CONSTRAINT CK_NotificationUserSettings_QuietDays CHECK(QuietDays NOT LIKE '%[^0-9,]%')
    );
END;
GO
