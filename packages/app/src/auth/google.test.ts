import { expect, it } from 'vitest';
import { createHarness } from '../test/harness.ts';
import { totpCode } from './totp.ts';
import {
  createAuthLimits,
  googleNurseSignUp,
  googleSignIn,
  resolveSession,
  startMfaEnrolment,
  verifyMfa,
} from './service.ts';

const input = {
  legalName: 'Google Tester',
  displayName: 'Legacy alias',
  roleTier: 'RN' as const,
  phone: '+1 555 0104',
  emailConsent: false,
  smsConsent: false,
};

it('creates an Applied nurse with Google and requires CareBridge MFA before access', async () => {
  const h = await createHarness();
  const ctx = { ...h.staff('OPS_EXEC'), principal: { kind: 'anonymous' } as const };
  const identity = { email: 'new-test@gmail.com', subject: 'stable-google-test-id' };
  const limits = createAuthLimits({ perIp: 100, perEmail: 100 });
  const pending = await googleNurseSignUp(ctx, identity, input, limits);
  expect(pending.next).toBe('MFA_ENROL');
  expect(await resolveSession(ctx, 'portal', pending.token)).toBeNull();
  const account = await ctx.repos.portalAccounts.findByEmail(identity.email);
  expect(account).toMatchObject({
    googleSubject: identity.subject,
    passwordHash: null,
    emailVerifiedAt: expect.any(Date),
  });
  const nurse = await ctx.repos.nurses.findByPortalAccountId(account!.id);
  expect(nurse).toMatchObject({
    legalName: input.legalName,
    displayName: input.legalName,
    stage: 'APPLIED',
  });
  expect(await ctx.repos.credentials.listByNurse(nurse!.id)).toHaveLength(4);
  const enrollment = await startMfaEnrolment(ctx, 'portal', pending.token);
  const { session } = await verifyMfa(
    ctx,
    'portal',
    pending.token,
    totpCode(enrollment.secret, ctx.now()),
    limits,
  );
  expect(await resolveSession(ctx, 'portal', session.token)).toMatchObject({ kind: 'nurse' });
  expect(await resolveSession(ctx, 'staff', session.token)).toBeNull();
  expect((await googleSignIn(ctx, 'portal', identity, limits)).next).toBe('MFA_VERIFY');
  await expect(
    googleSignIn(ctx, 'portal', { ...identity, subject: 'wrong-id' }, limits),
  ).rejects.toThrow();
  await expect(googleSignIn(ctx, 'staff', identity, limits)).rejects.toThrow();
  await expect(googleNurseSignUp(ctx, identity, input, limits)).rejects.toThrow(/already exists/);
}, 60_000);

it('uses Google as the first factor for a provisioned MFA-enabled account and preserves its role', async () => {
  const h = await createHarness(undefined, { auth: true });
  const ctx = { ...h.staff('OPS_EXEC'), principal: { kind: 'anonymous' } as const };
  const limits = createAuthLimits({ perIp: 100, perEmail: 100 });
  const identity = { email: 'ops.exec@carebridge.test', subject: 'staff-test-id' };
  const pending = await googleSignIn(ctx, 'staff', identity, limits);
  expect(pending.next).toBe('MFA_VERIFY');
  expect(await resolveSession(ctx, 'staff', pending.token)).toBeNull();
  await expect(googleSignIn(ctx, 'portal', identity, limits)).rejects.toThrow();
}, 60_000);
