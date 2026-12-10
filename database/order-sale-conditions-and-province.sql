-- Apply to the Airy application database before deploying the updated API.
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.Orders', 'SaleCondition') IS NULL
    ALTER TABLE dbo.Orders ADD SaleCondition varchar(20) NOT NULL
        CONSTRAINT DF_Orders_SaleCondition DEFAULT 'Sale'
        CONSTRAINT CK_Orders_SaleCondition CHECK (SaleCondition IN ('Sale','SampleNoReturn','SampleReturn'));
IF COL_LENGTH('dbo.Orders', 'OrderTermsJson') IS NULL
    ALTER TABLE dbo.Orders ADD OrderTermsJson nvarchar(max) NULL
        CONSTRAINT CK_Orders_OrderTermsJson CHECK (ISJSON(OrderTermsJson) = 1);
COMMIT TRANSACTION;
