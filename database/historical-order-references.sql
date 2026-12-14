SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
DECLARE @lock int;
EXEC @lock=sys.sp_getapplock @Resource='Airy.OrderNumber',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=15000;
IF @lock<0 THROW 52100,'No se pudo reservar la numeracion.',1;

IF OBJECT_ID('dbo.HistoricalOrderReferences','U') IS NULL
BEGIN
    CREATE TABLE dbo.HistoricalOrderReferences(
        Id bigint IDENTITY PRIMARY KEY,
        DocumentYear smallint NOT NULL,
        ClientCode varchar(30) NOT NULL,
        Document nvarchar(200) NOT NULL,
        SellerCode varchar(30) NOT NULL,
        ReferenceDate date NOT NULL,
        ReferenceYear AS YEAR(ReferenceDate) PERSISTED,
        ReferenceMonth AS MONTH(ReferenceDate) PERSISTED,
        SequenceNo int NOT NULL CHECK(SequenceNo>0),
        Number varchar(40) NOT NULL UNIQUE,
        IsAdjustment bit NOT NULL,
        CONSTRAINT UQ_HistoricalOrderReferences_Document UNIQUE(DocumentYear,ClientCode,Document),
        CONSTRAINT UQ_HistoricalOrderReferences_NumberParts UNIQUE(SellerCode,ReferenceYear,ReferenceMonth,SequenceNo)
    );
    CREATE TABLE dbo.HistoricalOrderReferenceLines(
        SourceDataset varchar(80) NOT NULL,
        SourceRow int NOT NULL,
        ReferenceId bigint NOT NULL REFERENCES dbo.HistoricalOrderReferences(Id),
        CONSTRAINT PK_HistoricalOrderReferenceLines PRIMARY KEY(SourceDataset,SourceRow),
        CONSTRAINT FK_HistoricalOrderReferenceLines_Source FOREIGN KEY(SourceDataset,SourceRow)
            REFERENCES dbo.HistoricalSalesLines(SourceDataset,SourceRow)
    );
    CREATE INDEX IX_HistoricalOrderReferenceLines_Reference ON dbo.HistoricalOrderReferenceLines(ReferenceId);
END;

SELECT h.SourceDataset,h.SourceRow,h.SourceYear,UPPER(TRIM(h.ClientCode)) ClientCode,
       UPPER(TRIM(h.InvoiceNumber)) Document,UPPER(TRIM(h.SellerCode)) SellerCode,
       CAST(h.SaleAtLocal AS date) SaleDate,
       CONVERT(bit,CASE WHEN h.ReasonCode IN ('8','9') OR UPPER(TRIM(h.InvoiceNumber)) LIKE 'C[BF]N%'
            OR UPPER(TRIM(h.InvoiceNumber)) LIKE 'D[BF]N%' THEN 1 ELSE 0 END) IsAdjustment
INTO #HistoricalReferenceSource
FROM dbo.vw_CommercialEffectiveHistorical h WHERE h.SourceYear IN (2025,2026);

IF EXISTS(SELECT 1 FROM #HistoricalReferenceSource
          WHERE NULLIF(ClientCode,'') IS NULL OR NULLIF(Document,'') IS NULL OR NULLIF(SellerCode,'') IS NULL
             OR SellerCode COLLATE Latin1_General_100_BIN2 LIKE '%[^A-Z0-9_-]%')
    THROW 52101,'Hay documentos sin una identidad utilizable.',1;

SELECT SourceYear,ClientCode,Document,MIN(SellerCode) SellerCode,MIN(SaleDate) ReferenceDate,
       MAX(CONVERT(tinyint,IsAdjustment)) IsAdjustment,COUNT(DISTINCT SellerCode) Sellers
INTO #HistoricalDocuments FROM #HistoricalReferenceSource GROUP BY SourceYear,ClientCode,Document;
IF EXISTS(SELECT 1 FROM #HistoricalDocuments WHERE Sellers<>1)
    THROW 52102,'Hay documentos con vendedor original ambiguo.',1;

-- CFN01002062 has movements in November and December. Its single reference uses November 4,
-- the earliest recorded sale date. The individual movement dates are retained.
;WITH candidates AS (
    SELECT d.*,YEAR(d.ReferenceDate) Y,MONTH(d.ReferenceDate) M
    FROM #HistoricalDocuments d
    WHERE NOT EXISTS(SELECT 1 FROM dbo.HistoricalOrderReferences r
        WHERE r.DocumentYear=d.SourceYear AND r.ClientCode=d.ClientCode AND r.Document=d.Document)
), series AS (
    SELECT SellerCode,SequenceYear Y,SequenceMonth M,SequenceNo FROM dbo.Orders WITH (UPDLOCK,HOLDLOCK)
    WHERE SequenceNo IS NOT NULL
    UNION ALL
    SELECT SellerCode,ReferenceYear,ReferenceMonth,SequenceNo FROM dbo.HistoricalOrderReferences
), maxima AS (
    SELECT SellerCode,Y,M,MAX(SequenceNo) LastNo FROM series GROUP BY SellerCode,Y,M
), numbered AS (
    SELECT c.*,COALESCE(m.LastNo,0)+ROW_NUMBER() OVER(
        PARTITION BY c.SellerCode,c.Y,c.M ORDER BY c.ReferenceDate,c.ClientCode,c.Document) SequenceNo
    FROM candidates c LEFT JOIN maxima m ON m.SellerCode=c.SellerCode AND m.Y=c.Y AND m.M=c.M
)
INSERT dbo.HistoricalOrderReferences(DocumentYear,ClientCode,Document,SellerCode,ReferenceDate,SequenceNo,Number,IsAdjustment)
SELECT SourceYear,ClientCode,Document,SellerCode,ReferenceDate,SequenceNo,
    CONCAT(SellerCode,'-',RIGHT(CONCAT('0',M),2),'-',Y,'-',
        CASE WHEN SequenceNo<10000 THEN RIGHT(CONCAT('000',SequenceNo),4) ELSE CONVERT(varchar(12),SequenceNo) END),
    IsAdjustment FROM numbered;

IF EXISTS(SELECT 1 FROM dbo.HistoricalOrderReferences r JOIN dbo.Orders o ON o.Number=r.Number OR
    (o.SellerCode=r.SellerCode AND o.SequenceYear=r.ReferenceYear AND o.SequenceMonth=r.ReferenceMonth AND o.SequenceNo=r.SequenceNo))
    THROW 52103,'La numeracion se cruza con una orden existente.',1;

INSERT dbo.HistoricalOrderReferenceLines(SourceDataset,SourceRow,ReferenceId)
SELECT h.SourceDataset,h.SourceRow,r.Id
FROM #HistoricalReferenceSource h JOIN dbo.HistoricalOrderReferences r
  ON r.DocumentYear=h.SourceYear AND r.ClientCode=h.ClientCode AND r.Document=h.Document
WHERE NOT EXISTS(SELECT 1 FROM dbo.HistoricalOrderReferenceLines l WHERE l.SourceDataset=h.SourceDataset AND l.SourceRow=h.SourceRow);

DROP TABLE #HistoricalDocuments;
DROP TABLE #HistoricalReferenceSource;
COMMIT;
