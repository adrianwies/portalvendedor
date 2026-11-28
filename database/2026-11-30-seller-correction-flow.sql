SET NOCOUNT ON;
SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.OrderApprovalEvents', N'U') IS NOT NULL
    BEGIN
        IF EXISTS (
            SELECT 1 FROM sys.check_constraints
            WHERE parent_object_id = OBJECT_ID(N'dbo.OrderApprovalEvents')
              AND name = N'CK_OrderApprovalEvents_Role'
        )
            ALTER TABLE dbo.OrderApprovalEvents DROP CONSTRAINT CK_OrderApprovalEvents_Role;

        ALTER TABLE dbo.OrderApprovalEvents WITH CHECK ADD CONSTRAINT CK_OrderApprovalEvents_Role
            CHECK (ApprovalRole IN ('Credits', 'Commercial', 'Warehouse', 'Seller'));
        ALTER TABLE dbo.OrderApprovalEvents CHECK CONSTRAINT CK_OrderApprovalEvents_Role;

        IF EXISTS (
            SELECT 1 FROM sys.check_constraints
            WHERE parent_object_id = OBJECT_ID(N'dbo.OrderApprovalEvents')
              AND name = N'CK_OrderApprovalEvents_Action'
        )
            ALTER TABLE dbo.OrderApprovalEvents DROP CONSTRAINT CK_OrderApprovalEvents_Action;

        IF EXISTS (
            SELECT 1 FROM sys.check_constraints
            WHERE parent_object_id = OBJECT_ID(N'dbo.OrderApprovalEvents')
              AND name = N'CK_OrderApprovalEvents_Action_v2'
        )
            ALTER TABLE dbo.OrderApprovalEvents DROP CONSTRAINT CK_OrderApprovalEvents_Action_v2;

        ALTER TABLE dbo.OrderApprovalEvents WITH CHECK ADD CONSTRAINT CK_OrderApprovalEvents_Action_v2
            CHECK (Action IN (
                'Approved', 'Observed', 'ObservationApproved', 'RejectionConfirmed',
                'Cancelled', 'CommercialEdited', 'SellerEdited', 'CreditsReset',
                'CorrectionRequested', 'CorrectionApplied', 'CorrectionApproved',
                'CorrectionRejected'
            ));
        ALTER TABLE dbo.OrderApprovalEvents CHECK CONSTRAINT CK_OrderApprovalEvents_Action_v2;
    END;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
