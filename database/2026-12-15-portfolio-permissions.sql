IF OBJECT_ID('dbo.CommercialPortfolioPermissions','U') IS NULL
BEGIN
    CREATE TABLE dbo.CommercialPortfolioPermissions (
        UserId int NOT NULL REFERENCES dbo.Users(Id),
        Permission varchar(12) NOT NULL CHECK(Permission IN ('Read','Transfer','Import','Confirm','Reverse')),
        CONSTRAINT PK_CommercialPortfolioPermissions PRIMARY KEY(UserId,Permission)
    );
END;
