/**
 * Email verification: on sign-up and on every email change (N-1.3). The new
 * address is held as `pendingEmail` and only replaces the current one when
 * the link sent to it is used. Tokens are single-use, expire after 24 h and
 * are stored only as SHA-256 hashes.
 */
import { audit, auditAccount } from '../audit.ts';
import { randomToken, sha256 } from '../auth/crypto.ts';
import type { ServiceContext } from '../context.ts';
import { BlockedError, ConflictError } from '../errors.ts';

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export async function requestEmailVerification(
  ctx: ServiceContext,
  portalAccountId: string,
  email: string,
): Promise<void> {
  const taken =
    (await ctx.repos.portalAccounts.findByEmail(email)) ??
    (await ctx.repos.portalAccounts.findByPendingEmail(email));
  if (taken && taken.id !== portalAccountId) {
    throw new ConflictError('that email address is already in use');
  }
  const account = await ctx.repos.portalAccounts.get(portalAccountId);
  if (!account) throw new BlockedError('account not found');
  const now = ctx.now();
  for (const open of await ctx.repos.emailVerifications.listOpenForAccount(portalAccountId)) {
    await ctx.repos.emailVerifications.update(open.id, { usedAt: now });
  }
  const token = randomToken();
  await ctx.repos.emailVerifications.insert({
    portalAccountId,
    email,
    tokenHash: sha256(token),
    expiresAt: new Date(now.getTime() + TOKEN_TTL_MS),
    usedAt: null,
  });
  const isChange = account.emailVerifiedAt !== null;
  if (isChange) await ctx.repos.portalAccounts.update(portalAccountId, { pendingEmail: email });
  await auditAccount(ctx, portalAccountId, {
    action: isChange ? 'account.email.changeRequested' : 'account.email.verificationSent',
    entityType: 'PortalAccount',
    entityId: portalAccountId,
    after: { pendingEmail: email },
  });
  // Transactional message the person just asked for (not marketing): it goes to
  // the address being verified, which is why it is sent with explicit consent.
  await ctx.integrations.messenger.email(
    {
      to: email,
      subject: 'Confirm your CareBridge email address',
      text: `Confirm this address for your CareBridge account:\n${ctx.appBaseUrl}/verify-email?token=${token}\n\nThe link expires in 24 hours. If you did not ask for this, ignore this email.`,
    },
    { emailConsent: true, smsConsent: false },
  );
}

export async function verifyEmail(ctx: ServiceContext, token: string): Promise<{ email: string }> {
  return ctx.repos.transaction(async () => {
    const row = await ctx.repos.emailVerifications.findByTokenHash(sha256(token));
    const now = ctx.now();
    if (!row || row.usedAt || row.expiresAt.getTime() < now.getTime()) {
      throw new BlockedError('this link is invalid or has expired');
    }
    const account = await ctx.repos.portalAccounts.get(row.portalAccountId);
    if (!account) throw new BlockedError('this link is invalid or has expired');
    const clash = await ctx.repos.portalAccounts.findByEmail(row.email);
    if (clash && clash.id !== account.id) throw new ConflictError('that email address is in use');

    await ctx.repos.emailVerifications.update(row.id, { usedAt: now });
    const updated = await ctx.repos.portalAccounts.update(account.id, {
      email: row.email,
      emailVerifiedAt: now,
      pendingEmail: null,
      status: account.status === 'INVITED' ? 'ACTIVE' : account.status,
    });
    const entry = {
      action: 'account.email.verified',
      entityType: 'PortalAccount',
      entityId: account.id,
      before: { email: account.email, status: account.status },
      after: { email: updated.email, status: updated.status },
    };
    if (ctx.principal.kind === 'nurse') await audit(ctx, entry);
    else await auditAccount(ctx, account.id, entry);
    // A changed email invalidates every other session (account takeover defence).
    if (account.emailVerifiedAt !== null) {
      await ctx.repos.portalSessions.revokeAllForAccount(account.id, now);
    }
    return { email: updated.email };
  });
}
