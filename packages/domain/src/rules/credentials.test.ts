import { describe, expect, it } from 'vitest';
import {
  allFourCredentialsValid,
  credentialAlertsDue,
  daysUntilExpiry,
  effectiveCredentialStatus,
  nightlyCredentialReview,
  type CredentialFacts,
} from './credentials.ts';

const PKT = 'Asia/Karachi';
/** 09:00 PKT on the given date. */
const pkt = (date: string, time = '09:00') => new Date(`${date}T${time}:00+05:00`);
const verified = (expiresOn: string, type: CredentialFacts['type'] = 'LICENCE') =>
  ({ id: `c-${type}`, type, status: 'VERIFIED', expiresOn }) as const;

describe('N-2.3 expiry is computed in the business time zone (Asia/Karachi)', () => {
  it('counts days from today in PKT', () => {
    expect(daysUntilExpiry('2027-03-31', pkt('2027-03-01'), PKT)).toBe(30);
  });

  it('00:30 PKT is already the next day in PKT although UTC is still the previous day', () => {
    const justAfterMidnightPkt = new Date('2027-03-01T19:30:00Z'); // 00:30 PKT on 2 March
    expect(daysUntilExpiry('2027-03-31', justAfterMidnightPkt, PKT)).toBe(29);
    expect(daysUntilExpiry('2027-03-31', justAfterMidnightPkt, 'UTC')).toBe(30);
  });
});

describe('BR-3 credential status ageing', () => {
  it.each([
    ['2027-06-01', 'VERIFIED'], // 92 days out
    ['2027-04-30', 'EXPIRING'], // 60 days out
    ['2027-03-02', 'EXPIRING'], // tomorrow
    ['2027-03-01', 'EXPIRED'], // today: reaching the expiry date means expired
    ['2027-02-01', 'EXPIRED'],
  ] as const)('a verified credential expiring %s is %s on 1 March 2027', (expiresOn, status) => {
    expect(effectiveCredentialStatus(verified(expiresOn), pkt('2027-03-01'), PKT)).toBe(status);
  });

  it.each(['MISSING', 'SUBMITTED', 'REJECTED'] as const)(
    'a %s credential does not age',
    (status) => {
      expect(
        effectiveCredentialStatus(
          { type: 'CPR', status, expiresOn: '2020-01-01' },
          pkt('2027-03-01'),
          PKT,
        ),
      ).toBe(status);
    },
  );

  it('N-2.1 all four credentials must be verified (EXPIRING still counts as verified)', () => {
    const four = (['LICENCE', 'CPR', 'TB', 'BACKGROUND'] as const).map((t) =>
      verified('2028-01-01', t),
    );
    expect(allFourCredentialsValid(four)).toBe(true);
    expect(
      allFourCredentialsValid([
        ...four.slice(0, 3),
        { ...verified('2028-01-01', 'BACKGROUND'), status: 'EXPIRING' },
      ]),
    ).toBe(true);
    expect(allFourCredentialsValid(four.slice(0, 3))).toBe(false);
    expect(
      allFourCredentialsValid([...four.slice(0, 3), { type: 'BACKGROUND', status: 'SUBMITTED' }]),
    ).toBe(false);
  });
});

describe('BR-14 alerts fire once per credential at 60, 30 and 14 days', () => {
  const cred = verified('2027-06-30');

  it.each([
    ['2027-04-30', null], // 61 days: nothing yet
    ['2027-05-01', 60], // 60 days
    ['2027-05-31', 30], // 30 days (60 already sent)
    ['2027-06-16', 14], // 14 days
  ] as const)('on %s notifies %s', (date, expected) => {
    const sent = [60, 30, 14]
      .filter((t) => expected === null || t > expected)
      .map((threshold) => ({ threshold, expiresOn: '2027-06-30' }));
    expect(credentialAlertsDue(cred, sent, pkt(date), PKT).notify).toBe(expected);
  });

  it('never sends the same threshold twice for the same expiry date', () => {
    const sent = [{ threshold: 60, expiresOn: '2027-06-30' }];
    expect(credentialAlertsDue(cred, sent, pkt('2027-05-10'), PKT)).toEqual({
      record: [],
      notify: null,
    });
  });

  it('a renewed credential (new expiry date) alerts again', () => {
    const sentForOldExpiry = [60, 30, 14].map((threshold) => ({
      threshold,
      expiresOn: '2026-06-30',
    }));
    expect(credentialAlertsDue(cred, sentForOldExpiry, pkt('2027-05-01'), PKT).notify).toBe(60);
  });

  it('after missed nightly runs, records every crossed threshold but sends only the most urgent', () => {
    expect(credentialAlertsDue(cred, [], pkt('2027-06-20'), PKT)).toEqual({
      record: [60, 30, 14],
      notify: 14,
    });
  });

  it('time-travel: walking day by day from 90 days out sends exactly three alerts', () => {
    const sent: { threshold: number; expiresOn: string }[] = [];
    const notified: number[] = [];
    for (let d = 90; d >= 1; d--) {
      const now = new Date(Date.parse('2027-06-30T09:00:00+05:00') - d * 86_400_000);
      const due = credentialAlertsDue(cred, sent, now, PKT);
      sent.push(...due.record.map((threshold) => ({ threshold, expiresOn: '2027-06-30' })));
      if (due.notify !== null) notified.push(due.notify);
    }
    expect(notified).toEqual([60, 30, 14]);
  });

  it('no alerts for expired or unverified credentials', () => {
    expect(credentialAlertsDue(cred, [], pkt('2027-07-01'), PKT).notify).toBeNull();
    expect(
      credentialAlertsDue({ ...cred, status: 'SUBMITTED' }, [], pkt('2027-06-20'), PKT).notify,
    ).toBeNull();
  });
});

describe('BR-3 nightly credential review', () => {
  const creds = [verified('2027-03-01', 'CPR'), verified('2028-01-01', 'LICENCE')];

  it('moves a Bench Approved nurse with an expired credential to Bench Hold and creates a credential-impact Task', () => {
    expect(
      nightlyCredentialReview({ stage: 'BENCH_APPROVED' }, creds, pkt('2027-03-01'), PKT),
    ).toEqual({
      statusUpdates: [{ credentialId: 'c-CPR', to: 'EXPIRED' }],
      moveToBenchHold: true,
      createCredentialImpactTask: true,
    });
  });

  it('the day before expiry only marks the credential Expiring', () => {
    const review = nightlyCredentialReview(
      { stage: 'BENCH_APPROVED' },
      creds,
      pkt('2027-02-28'),
      PKT,
    );
    expect(review.moveToBenchHold).toBe(false);
    expect(review.statusUpdates).toEqual([{ credentialId: 'c-CPR', to: 'EXPIRING' }]);
  });

  it('a nurse not on the bench gets status updates but no stage change', () => {
    const review = nightlyCredentialReview(
      { stage: 'CONTRACT_SENT' },
      creds,
      pkt('2027-03-01'),
      PKT,
    );
    expect(review.moveToBenchHold).toBe(false);
    expect(review.statusUpdates).toHaveLength(1);
  });
});
