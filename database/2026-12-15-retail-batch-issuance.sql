IF COL_LENGTH('dbo.RetailOrderDrafts','CompletedWithoutOrder') IS NULL
    ALTER TABLE dbo.RetailOrderDrafts ADD CompletedWithoutOrder bit NOT NULL
        CONSTRAINT DF_RetailOrderDrafts_CompletedWithoutOrder DEFAULT 0;
IF COL_LENGTH('dbo.RetailOrderDrafts','IssueState') IS NULL
    ALTER TABLE dbo.RetailOrderDrafts ADD IssueState varchar(12) NULL;
IF COL_LENGTH('dbo.RetailOrderDrafts','IssueMessage') IS NULL
    ALTER TABLE dbo.RetailOrderDrafts ADD IssueMessage nvarchar(500) NULL;
