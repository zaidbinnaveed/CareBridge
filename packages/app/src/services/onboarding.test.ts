import { describe, expect, it } from 'vitest';
import { CREDENTIAL_TYPES } from '@carebridge/domain';
import * as onboarding from './onboarding.ts';
import * as staffNurses from './staff-nurses.ts';
import { totpCode } from '../auth/totp.ts';
import { DEV_TOTP_SECRET, PDF, PNG, createHarness } from '../test/harness.ts';
import { createApplicant, envelopeOf, upload } from '../test/flows.ts';

describe('Acceptance 1: applicant -> Bench Approved (N-1.5, N-1.6, N-2.1, N-2.2, BR-2)', () => {
  it('signs up, uploads four credentials, signs both agreements, is verified and reaches Bench Approved', async () => {
    const h = await createHarness();
    const n = await createApplicant(h, 'Nina');
    const me = await h.nurse('Nina');
    const ce = h.staff('CLINICAL_EXEC');

    expect((await onboarding.getOnboarding(me)).stage).toBe('APPLIED');
    // Contractor agreement only once the stage is Contract Sent (N-1.5).
    await expect(onboarding.startSigning(me, 'CONTRACTOR')).rejects.toMatchObject({
      code: 'BLOCKED',
    });

    for (const [i, type] of CREDENTIAL_TYPES.entries()) {
      const creds = await h.audited(() =>
        onboarding.uploadCredentialDocument(me, upload(type), { body: PDF }),
      );
      expect(creds.find((c) => c.type === type)?.status).toBe('SUBMITTED');
      expect((await h.nurseByName('Nina'))?.stage).toBe(i < 3 ? 'APPLIED' : 'CREDENTIALING');
    }

    // Privacy acknowledgement can be signed before Bench Approved (N-1.6).
    const privacy = await h.audited(() => onboarding.startSigning(me, 'PRIVACY'));
    expect(privacy.signingUrl).toMatch(/^http:\/\/app\.test\/dev\/fake-esign\//);
    h.fakes.eSignature.simulateSigned(envelopeOf(privacy.signingUrl));
    await h.audited(() => onboarding.syncEnvelope(h.system(), envelopeOf(privacy.signingUrl)));

    for (const [i, type] of CREDENTIAL_TYPES.entries()) {
      const r = await h.audited(() =>
        onboarding.reviewCredential(ce, n.id, type, { decision: 'VERIFY' }),
      );
      expect(r.stage).toBe(i < 3 ? 'CREDENTIALING' : 'CONTRACT_SENT');
    }

    const contractor = await h.audited(() => onboarding.startSigning(me, 'CONTRACTOR'));
    // BR-2: not Bench Approved until the contractor agreement is actually signed.
    expect((await h.nurseByName('Nina'))?.stage).toBe('CONTRACT_SENT');
    h.fakes.eSignature.simulateSigned(envelopeOf(contractor.signingUrl));
    // The nurse returning to the onboarding page pulls the signed status.
    const after = await h.audited(() => onboarding.getOnboarding(me));
    expect(after.stage).toBe('BENCH_APPROVED');
    expect(after.assignable).toBe(true);
    expect(after.steps.find((s) => s.key === 'contractor')?.status).toBe('DONE');

    const actions = (await h.tables.audit.all()).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'credential.document.uploaded',
        'credential.verified',
        'agreement.envelope.created',
        'agreement.envelope.synced',
        'nurse.stage.DOCUMENTS_UPLOADED',
        'nurse.stage.CREDENTIALS_VERIFIED',
        'nurse.stage.AGREEMENTS_SIGNED',
      ]),
    );
  });

  it('N-2.2: rejects a file whose content does not match its declared type', async () => {
    const h = await createHarness();
    await createApplicant(h, 'Nina');
    await expect(
      onboarding.uploadCredentialDocument(await h.nurse('Nina'), upload('CPR'), { body: PNG }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('N-2.2: refuses an already expired document', async () => {
    const h = await createHarness();
    await createApplicant(h, 'Nina');
    await expect(
      onboarding.uploadCredentialDocument(await h.nurse('Nina'), upload('CPR', '2026-11-30'), {
        body: PDF,
      }),
    ).rejects.toMatchObject({ code: 'BLOCKED' });
  });

  it('only executives verify credentials; a rejection is shown to the nurse', async () => {
    const h = await createHarness();
    const n = await createApplicant(h, 'Nina');
    await onboarding.uploadCredentialDocument(await h.nurse('Nina'), upload('TB'), { body: PDF });
    for (const role of ['CARE_COORDINATOR', 'MEDICAL_ASSISTANT', 'BILLING', 'AUDITOR'] as const) {
      await expect(
        onboarding.reviewCredential(h.staff(role), n.id, 'TB', { decision: 'VERIFY' }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    await onboarding.reviewCredential(h.staff('OPS_EXEC'), n.id, 'TB', {
      decision: 'REJECT',
      rejectionReason: 'Scan unreadable',
    });
    const tb = (await onboarding.listMyCredentials(await h.nurse('Nina'))).find(
      (c) => c.type === 'TB',
    );
    expect(tb).toMatchObject({ status: 'REJECTED', rejectionReason: 'Scan unreadable' });
    const alerts = await onboarding.getAlerts(await h.nurse('Nina'));
    expect(alerts).toContainEqual(expect.objectContaining({ kind: 'CREDENTIAL_REJECTED' }));
  });

  it('a renewal upload keeps a verified credential valid until staff review it', async () => {
    const h = await createHarness();
    const bella = (await h.nurseByName('Bella'))!;
    await onboarding.uploadCredentialDocument(
      await h.nurse('Bella'),
      upload('LICENCE', '2029-01-01'),
      {
        body: PDF,
      },
    );
    let lic = (await onboarding.listMyCredentials(await h.nurse('Bella'))).find(
      (c) => c.type === 'LICENCE',
    );
    expect(lic).toMatchObject({ status: 'EXPIRING', renewalPending: true });
    await onboarding.reviewCredential(h.staff('CLINICAL_EXEC'), bella.id, 'LICENCE', {
      decision: 'VERIFY',
    });
    lic = (await onboarding.listMyCredentials(await h.nurse('Bella'))).find(
      (c) => c.type === 'LICENCE',
    );
    expect(lic).toMatchObject({
      status: 'VERIFIED',
      expiresOn: '2029-01-01',
      renewalPending: false,
    });
  });
});

describe('N-1.2 to N-1.4 profile', () => {
  it('returns only the signed-in nurse’s profile, with zone and language tags', async () => {
    const h = await createHarness();
    const me = await onboarding.getMe(await h.nurse('Bella'));
    expect(me).toMatchObject({
      displayName: 'Bella',
      roleTier: 'RN',
      zone: 'North',
      languages: ['en'],
    });
    expect(me.hold).toBeNull();
  });

  it('updates phone and availability at once, and holds a new email until verified', async () => {
    const h = await createHarness(undefined, { auth: true });
    const me = await h.nurse('Bella');
    const updated = await h.audited(() =>
      onboarding.updateMe(me, {
        phone: '+1 555 0177',
        availability: [{ day: 2, from: '07:00', to: '19:00' }],
        email: 'bella.new@nurse.test',
        // Owner decision 2026-11-28: an email change needs a fresh MFA code.
        mfaCode: totpCode(DEV_TOTP_SECRET, h.now),
      }),
    );
    expect(updated).toMatchObject({
      phone: '+1 555 0177',
      email: 'bella.bench@nurse.test',
      pendingEmail: 'bella.new@nurse.test',
      availability: [{ day: 2, from: '07:00', to: '19:00' }],
    });
    const mail = h.fakes.messaging.emailOutbox.at(-1);
    expect(mail?.to).toBe('bella.new@nurse.test');
    const token = /token=([\w-]+)/.exec(mail?.text ?? '')?.[1] as string;
    const { verifyEmail } = await import('./email-verification.ts');
    await h.audited(() => verifyEmail(me, token));
    expect((await onboarding.getMe(me)).email).toBe('bella.new@nurse.test');
    // Single use.
    await expect(verifyEmail(me, token)).rejects.toMatchObject({ code: 'BLOCKED' });
  });

  it('refuses an email address already used by another account', async () => {
    const h = await createHarness(undefined, { auth: true });
    await expect(
      onboarding.updateMe(await h.nurse('Bella'), {
        email: 'ben.bench@nurse.test',
        mfaCode: totpCode(DEV_TOTP_SECRET, h.now),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('N-2.5 tax forms', () => {
  it('upload then staff check marks the package complete', async () => {
    const h = await createHarness();
    const bianca = (await h.nurseByName('Bianca'))!;
    await h.audited(async () =>
      onboarding.uploadTaxForm(
        await h.nurse('Bianca'),
        { mimeType: 'application/pdf', sizeBytes: PDF.byteLength, filename: 'w9.pdf' },
        { body: PDF },
      ),
    );
    expect((await onboarding.getOnboarding(await h.nurse('Bianca'))).steps.at(-1)?.status).toBe(
      'WAITING',
    );
    await h.audited(() =>
      onboarding.reviewTaxForms(h.staff('OPS_EXEC'), bianca.id, { decision: 'VERIFY' }),
    );
    expect((await h.nurseByName('Bianca'))?.taxFormsComplete).toBe(true);
  });
});

describe('executive stage decisions (owner decisions 2026-11-27)', () => {
  it('a lift that needs re-verification stays pending until it is done', async () => {
    const h = await createHarness();
    const bella = (await h.nurseByName('Bella'))!;
    const ce = h.staff('CLINICAL_EXEC');
    await staffNurses.nurseStageAction(ce, bella.id, {
      action: 'EXEC_HOLD',
      reason: 'Complaint under review',
    });
    expect((await h.nurseByName('Bella'))?.stage).toBe('BENCH_HOLD');
    const r = await h.audited(() =>
      staffNurses.nurseStageAction(ce, bella.id, {
        action: 'EXEC_LIFT_HOLD',
        reason: 'Review closed',
        reverify: ['CPR'],
      }),
    );
    expect(r.stage).toBe('BENCH_HOLD');
    expect(r.pending.join()).toMatch(/CPR not re-verified/);
    await onboarding.reviewCredential(ce, bella.id, 'CPR', { decision: 'VERIFY' });
    expect((await h.nurseByName('Bella'))?.stage).toBe('BENCH_APPROVED');
  });

  it('only executives force holds; a Care Coordinator cannot', async () => {
    const h = await createHarness();
    const bella = (await h.nurseByName('Bella'))!;
    await expect(
      staffNurses.nurseStageAction(h.staff('CARE_COORDINATOR'), bella.id, {
        action: 'EXEC_INACTIVATE',
        reason: 'x',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('BR-5: leaving an expiry hold needs all four credentials re-verified, not just the expired one', async () => {
    const h = await createHarness();
    const harry = (await h.nurseByName('Harry'))!;
    const ce = h.staff('CLINICAL_EXEC');
    await onboarding.uploadCredentialDocument(await h.nurse('Harry'), upload('CPR'), { body: PDF });
    await onboarding.reviewCredential(ce, harry.id, 'CPR', { decision: 'VERIFY' });
    expect((await h.nurseByName('Harry'))?.stage).toBe('BENCH_HOLD');
    for (const type of ['LICENCE', 'TB'] as const) {
      await onboarding.reviewCredential(ce, harry.id, type, { decision: 'VERIFY' });
    }
    expect((await h.nurseByName('Harry'))?.stage).toBe('BENCH_HOLD');
    await onboarding.reviewCredential(ce, harry.id, 'BACKGROUND', { decision: 'VERIFY' });
    expect((await h.nurseByName('Harry'))?.stage).toBe('BENCH_APPROVED');
  });

  it('N-2.4: the hold alert explains full re-credentialing', async () => {
    const h = await createHarness();
    const alerts = await onboarding.getAlerts(await h.nurse('Harry'));
    expect(alerts[0]).toMatchObject({ kind: 'BENCH_HOLD' });
    expect('message' in alerts[0]! && alerts[0].message).toMatch(/full re-credentialing/);
  });
});
