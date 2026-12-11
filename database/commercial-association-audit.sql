SET XACT_ABORT ON;
IF OBJECT_ID(N'dbo.CommercialAssociationAudit',N'U') IS NULL
BEGIN
    CREATE TABLE dbo.CommercialAssociationAudit (
        Id bigint IDENTITY PRIMARY KEY,
        AssociationType varchar(24) NOT NULL,
        SubjectKey varchar(30) NOT NULL,
        PreviousValue varchar(30) NULL,
        NewValue varchar(30) NULL,
        ActorUserId int NOT NULL REFERENCES dbo.Users(Id),
        RecordedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_CommercialAssociationAudit_Subject
        ON dbo.CommercialAssociationAudit(AssociationType,SubjectKey,Id DESC);
END;
