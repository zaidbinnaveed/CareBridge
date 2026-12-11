ALTER TABLE "StaffUser" ADD COLUMN "reconciliationDelegatedUntil" TIMESTAMPTZ(3);

-- Once approved the snapshot is the account of work that generated the invoice and ledger drawdown.
CREATE FUNCTION carebridge_lock_approved_reconciliation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'APPROVED' THEN
    RAISE EXCEPTION 'Approved reconciliations are immutable' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "ReconciliationDraft_approved_lock"
BEFORE UPDATE OR DELETE ON "ReconciliationDraft"
FOR EACH ROW EXECUTE FUNCTION carebridge_lock_approved_reconciliation();

CREATE UNIQUE INDEX "LedgerEntry_drawdown_per_invoice"
ON "LedgerEntry" ("invoiceId") WHERE "kind" = 'DRAWDOWN' AND "invoiceId" IS NOT NULL;
