import { describe, expect, it } from 'vitest';
import { benchHoldImpact, type AssignmentFacts } from './bench-hold.ts';
import { canNurseAccessEpisodeChannel, currentNurseIdsForEpisode } from './channel-access.ts';
import { fatigueWarnings, type FatigueShift } from './fatigue.ts';
import { validateShiftLength } from './shifts.ts';

const at = (iso: string) => new Date(iso);
const hours = (start: string, h: number) => ({
  startsAt: at(start),
  endsAt: new Date(at(start).getTime() + h * 3_600_000),
});

describe('BR-4 Bench Hold mid-episode', () => {
  const now = at('2027-03-10T12:00:00Z');
  const a = (
    id: string,
    episodeId: string,
    start: string,
    h: number,
    status: AssignmentFacts['status'] = 'ASSIGNED',
  ): AssignmentFacts => ({
    assignmentId: id,
    episodeId,
    status,
    ...hours(start, h),
  });

  it('lets the current shift finish, releases future assignments, and asks for re-staffing per episode', () => {
    const result = benchHoldImpact(
      [
        a('current', 'ep-1', '2027-03-10T08:00:00Z', 12),
        a('future-1', 'ep-1', '2027-03-11T08:00:00Z', 12),
        a('future-2', 'ep-1', '2027-03-12T08:00:00Z', 12),
        a('future-3', 'ep-2', '2027-03-13T08:00:00Z', 8),
        a('past', 'ep-2', '2027-03-01T08:00:00Z', 8, 'COMPLETED'),
        a('released', 'ep-3', '2027-03-14T08:00:00Z', 8, 'RELEASED'),
      ],
      now,
    );
    expect(result).toEqual({
      keepAssignmentIds: ['current'],
      releaseAssignmentIds: ['future-1', 'future-2', 'future-3'],
      restaffEpisodeIds: ['ep-1', 'ep-2'],
    });
  });
});

describe('BR-6 shift length is 8 h to 16 h', () => {
  it.each([
    [8, true],
    [12, true],
    [16, true],
    [7.99, false],
    [16.01, false],
    [0, false],
  ])('%s h -> ok=%s', (h, ok) => {
    const { startsAt, endsAt } = hours('2027-03-10T08:00:00Z', h);
    expect(validateShiftLength(startsAt, endsAt).ok).toBe(ok);
  });

  it('rejects an end before the start', () => {
    expect(validateShiftLength(at('2027-03-10T20:00:00Z'), at('2027-03-10T08:00:00Z')).ok).toBe(
      false,
    );
  });
});

describe('BR-13 fatigue soft warning', () => {
  const PKT = 'Asia/Karachi';
  const shift = (episodeId: string, date: string, h: number): FatigueShift => ({
    episodeId,
    ...hours(`${date}T07:00:00+05:00`, h),
  });

  it('warns after three consecutive 16 h days', () => {
    const shifts = ['2027-03-01', '2027-03-02', '2027-03-03'].map((d) => shift('ep-1', d, 16));
    expect(fatigueWarnings(shifts, PKT)).toEqual([
      { kind: 'CONSECUTIVE_LONG_DAYS', days: 3, endingOn: '2027-03-03' },
    ]);
  });

  it('does not warn for two consecutive 16 h days, or three non-consecutive ones', () => {
    expect(
      fatigueWarnings(
        ['2027-03-01', '2027-03-02'].map((d) => shift('ep-1', d, 16)),
        PKT,
      ),
    ).toEqual([]);
    expect(
      fatigueWarnings(
        ['2027-03-01', '2027-03-02', '2027-03-04'].map((d) => shift('ep-1', d, 16)),
        PKT,
      ),
    ).toEqual([]);
  });

  it('warns for a 7-day same-nurse streak on one episode (default threshold, configurable)', () => {
    const week = Array.from({ length: 7 }, (_, i) => shift('ep-1', `2027-03-0${i + 1}`, 8));
    expect(fatigueWarnings(week, PKT)).toEqual([
      { kind: 'SAME_NURSE_STREAK', episodeId: 'ep-1', days: 7, endingOn: '2027-03-07' },
    ]);
    expect(fatigueWarnings(week.slice(0, 6), PKT)).toEqual([]);
    expect(fatigueWarnings(week.slice(0, 5), PKT, { sameNurseStreakDays: 5 })).toHaveLength(1);
  });

  it('counts days in the business time zone: 23:00 and 01:00 PKT are different days', () => {
    const lateNight: FatigueShift = { episodeId: 'ep-1', ...hours('2027-03-01T23:00:00+05:00', 8) };
    const earlyMorning: FatigueShift = {
      episodeId: 'ep-1',
      ...hours('2027-03-03T01:00:00+05:00', 8),
    };
    const middle = shift('ep-1', '2027-03-02', 8);
    const warnings = fatigueWarnings([lateNight, middle, earlyMorning], PKT, {
      sameNurseStreakDays: 3,
    });
    expect(warnings).toEqual([
      { kind: 'SAME_NURSE_STREAK', episodeId: 'ep-1', days: 3, endingOn: '2027-03-03' },
    ]);
  });
});

describe('BR-15 episode channel access', () => {
  const assignments = [
    { nurseId: 'n-1', episodeId: 'ep-1', status: 'ASSIGNED' as const },
    { nurseId: 'n-1', episodeId: 'ep-2', status: 'RELEASED' as const },
    { nurseId: 'n-2', episodeId: 'ep-2', status: 'COMPLETED' as const },
  ];

  it('allows a nurse with a current assignment on the episode', () => {
    expect(canNurseAccessEpisodeChannel('n-1', 'ep-1', assignments)).toBe(true);
  });

  it('access ends when the assignment ends (released or completed)', () => {
    expect(canNurseAccessEpisodeChannel('n-1', 'ep-2', assignments)).toBe(false);
    expect(canNurseAccessEpisodeChannel('n-2', 'ep-2', assignments)).toBe(false);
  });

  it('never grants access via another nurse’s assignment', () => {
    expect(canNurseAccessEpisodeChannel('n-2', 'ep-1', assignments)).toBe(false);
    expect(currentNurseIdsForEpisode('ep-1', assignments)).toEqual(['n-1']);
  });
});
