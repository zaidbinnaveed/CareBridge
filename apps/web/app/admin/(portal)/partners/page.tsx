import { partners } from '@carebridge/app';
import { Card, EmptyState, PageHeader } from '@carebridge/ui';
import {
  OrganizationForm,
  PartnerContactForm,
  PartnerStatusForm,
} from '@/components/partner/partner-management';
import { NoAccess, readOrForbidden } from '@/components/staff/access';
import { staffPage } from '@/server/page';

export default async function PartnersPage() {
  const ctx = await staffPage('admin');
  const organizations = await readOrForbidden(() => partners.listOrganizations(ctx));
  if (!organizations) return <NoAccess />;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Referral partners"
        description="Manage organizations and provision their portal accounts."
      />
      <Card className="space-y-3">
        <h2 className="text-lg font-semibold">Add an organization</h2>
        <OrganizationForm />
      </Card>
      {organizations.length === 0 ? (
        <EmptyState title="No partner organizations" />
      ) : (
        <ul className="space-y-3">
          {organizations.map((organization) => (
            <li key={organization.id}>
              <Card className="space-y-3">
                <h2 className="text-lg font-semibold">{organization.name}</h2>
                <p>{organization.active ? 'Active' : 'Inactive'}</p>
                <PartnerStatusForm partnerId={organization.id} active={organization.active} />
                {organization.contacts.length > 0 && (
                  <ul className="space-y-1 text-sm">
                    {organization.contacts.map((contact) => (
                      <li key={contact.email}>
                        {contact.name} · {contact.email}
                      </li>
                    ))}
                  </ul>
                )}
                {organization.active && (
                  <details>
                    <summary className="cursor-pointer font-medium">
                      Provision partner contact
                    </summary>
                    <PartnerContactForm partnerId={organization.id} />
                  </details>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
