import type { ConfigChangeRequest, Invoice, ReconciliationDraft } from '@carebridge/db';
import type { OperationsTable } from './operations-data.ts';

export interface ManagementRepository {
  configChanges: OperationsTable<ConfigChangeRequest>;
  reconciliations: OperationsTable<ReconciliationDraft>;
  invoices: Pick<OperationsTable<Invoice>, 'find' | 'insert'>;
}
