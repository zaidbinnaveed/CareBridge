import { management } from '@carebridge/app';
import { can } from '@carebridge/domain';
import { Badge, Card, PageHeader } from '@carebridge/ui';
import { NoAccess, readOrForbidden } from '@/components/staff/access';
import {
  DelegateApproval,
  ProvisionStaff,
  UpdateStaff,
} from '@/components/staff/staff-management-forms';
import { ROLE } from '@/lib/labels';
import { staffPage } from '@/server/page';

export default async function StaffPage() {
  const ctx = await staffPage('admin');
  const rows = await readOrForbidden(() => management.listStaff(ctx));
  if (!rows) return <NoAccess />;
  const clinical = can(ctx.principal.actor, 'reconciliation.delegate', {});
  const coordinators = rows.filter((row) => row.active && row.roles.includes('CARE_COORDINATOR'));
  return (
    <>
      <PageHeader
        title="Staff users"
        description="Provision staff accounts, assign roles, and manage backup reconciliation approval."
      />
      <div className="space-y-4">
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">New staff account</h2>
          <p className="text-sm text-muted">
            Staff enrol in authenticator MFA when they first sign in.
          </p>
          <ProvisionStaff clinical={clinical} />
        </Card>
        {rows.map((row) => (
          <Card key={row.id} className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <h2 className="text-lg font-semibold">{row.name}</h2>
              <Badge tone={row.active ? 'success' : 'neutral'}>
                {row.active ? 'Active' : 'Disabled'}
              </Badge>
            </div>
            <p>{row.email}</p>
            <p className="text-sm text-muted">
              {row.roles.map((role) => ROLE[role] ?? role).join(', ')} | MFA{' '}
              {row.mfaEnabled ? 'enrolled' : 'pending'}
            </p>
            {row.delegatedUntil && (
              <p>Backup approval expires {row.delegatedUntil.toISOString().slice(0, 10)} UTC.</p>
            )}
            {row.mayManage && (
              <details className="space-y-3">
                <summary className="cursor-pointer">Manage access</summary>
                <UpdateStaff
                  id={row.id}
                  active={row.active}
                  roles={row.roles}
                  clinical={clinical}
                  coordinators={coordinators}
                />
              </details>
            )}
            {row.mayDelegate && (
              <details className="space-y-3">
                <summary className="cursor-pointer">Delegate backup approval</summary>
                <DelegateApproval id={row.id} />
              </details>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
