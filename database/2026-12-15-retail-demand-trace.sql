IF COL_LENGTH('dbo.UnmetDemand','RetailDraftId') IS NULL
    ALTER TABLE dbo.UnmetDemand ADD RetailDraftId bigint NULL
        CONSTRAINT FK_UnmetDemand_RetailDraft REFERENCES dbo.RetailOrderDrafts(Id);
IF COL_LENGTH('dbo.RetailOrderDrafts','StockConfirmedAt') IS NULL
    ALTER TABLE dbo.RetailOrderDrafts ADD StockConfirmedAt datetime2 NULL;
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.UnmetDemand') AND name='IX_UnmetDemand_RetailDraftId')
    CREATE INDEX IX_UnmetDemand_RetailDraftId ON dbo.UnmetDemand(RetailDraftId) WHERE RetailDraftId IS NOT NULL;
