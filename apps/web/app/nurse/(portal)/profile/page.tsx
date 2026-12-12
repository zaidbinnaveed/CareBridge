import { auth, loadSettings, onboarding } from '@carebridge/app';
import { cookies } from 'next/headers';
import { Badge, Card, PageHeader } from '@carebridge/ui';
import { ProfileForm } from '@/components/nurse/profile-form';
import { SecuritySettings } from '@/components/nurse/security-settings';
import { DEVICE_COOKIE } from '@/server/principal';
import { formatDate } from '@/lib/format';
import { NURSE_STAGE, labelOf } from '@/lib/labels';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Profile | CareBridge Nurse' };

/**
 * Screen 11: profile (N-1.2), contact details and weekly availability (N-1.3),
 * zone and language tags read only (N-1.4).
 */
export default async function ProfilePage() {
  const ctx = await nursePage();
  const me = await onboarding.getMe(ctx);
  const tz = (await loadSettings(ctx.repos)).businessTimeZone;
  const devices = (
    await auth.listTrustedDevices(ctx, (await cookies()).get(DEVICE_COOKIE)?.value ?? null)
  ).map((d) => ({
    id: d.id,
    label: d.label,
    current: d.current,
    lastUsed: formatDate(d.lastUsedAt, tz),
    until: formatDate(d.expiresAt, tz),
  }));
  const stage = labelOf(NURSE_STAGE, me.stage);
  return (
    <div className="profile-workspace space-y-4">
      <PageHeader
        title="Profile and availability"
        actions={<Badge tone={stage.tone}>{stage.label}</Badge>}
      />
      <div className="v3-profile-layout">
        <Card aria-labelledby="about-heading">
          <h2 id="about-heading" className="text-lg font-semibold">
            About you
          </h2>
          <dl className="v3-profile-facts">
            <div>
              <dt className="text-sm text-muted">Legal name</dt>
              <dd>{me.legalName}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Nurse ID</dt>
              <dd className="break-all font-mono text-sm">{me.id}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Role</dt>
              <dd>{me.roleTier}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Zone (set by staff)</dt>
              <dd>{me.zone ?? 'Not assigned yet'}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Languages (set by staff)</dt>
              <dd>{me.languages.length ? me.languages.join(', ') : 'None recorded'}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Specialties</dt>
              <dd>{me.specialties.length ? me.specialties.join(', ') : 'None recorded'}</dd>
            </div>
          </dl>
        </Card>
        <div className="space-y-4">
          <ProfileForm
            email={me.email}
            pendingEmail={me.pendingEmail}
            phone={me.phone ?? ''}
            availability={me.availability}
            emailConsent={me.emailConsent}
            smsConsent={me.smsConsent}
          />
          <SecuritySettings devices={devices} />
        </div>
      </div>
    </div>
  );
}
