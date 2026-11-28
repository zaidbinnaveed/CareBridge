import { describe, expect, it } from 'vitest';
import {
  canRequestGeoException,
  checkGeofence,
  evaluateClockIn,
  evaluateClockOut,
  findReliefShift,
  haversineMeters,
  requiredChecklistItems,
  type LatLng,
} from './geo-clock.ts';

// A fictional site. 0.001 degrees of latitude is about 111 m.
const site: LatLng = { lat: 24.8607, lng: 67.0011 };
const north = (metres: number): LatLng => ({ lat: site.lat + metres / 111_195, lng: site.lng });

describe('haversine distance', () => {
  it('is zero at the same point and symmetric', () => {
    expect(haversineMeters(site, site)).toBe(0);
    expect(haversineMeters(site, north(500))).toBeCloseTo(haversineMeters(north(500), site), 6);
  });

  it('matches a known distance (Karachi to Lahore is about 1,030 km)', () => {
    const lahore = { lat: 31.5204, lng: 74.3587 };
    expect(haversineMeters(site, lahore) / 1000).toBeGreaterThan(1020);
    expect(haversineMeters(site, lahore) / 1000).toBeLessThan(1045);
  });
});

describe('BR-7 geofence (150 m default, configurable)', () => {
  it.each([
    [0, true],
    [149, true],
    [150, true],
    [151, false],
    [400, false],
  ])('%s m from the site -> inside=%s', (m, inside) => {
    expect(checkGeofence(site, north(m)).inside).toBe(inside);
  });

  it('uses the configured radius', () => {
    expect(checkGeofence(site, north(200), 250).inside).toBe(true);
  });
});

describe('N-4.1 clock in', () => {
  const shiftStartsAt = new Date('2027-03-10T08:00:00+05:00');
  const shiftEndsAt = new Date('2027-03-10T20:00:00+05:00');
  const base = { shiftStartsAt, shiftEndsAt, site, position: north(20) };

  it('allows clock-in on site from 15 minutes before start', () => {
    expect(evaluateClockIn({ ...base, now: new Date('2027-03-10T07:45:00+05:00') }).allowed).toBe(
      true,
    );
  });

  it('blocks clock-in more than 15 minutes early', () => {
    expect(evaluateClockIn({ ...base, now: new Date('2027-03-10T07:44:00+05:00') }).blocks).toEqual(
      ['TOO_EARLY'],
    );
  });

  it('blocks clock-in outside the geofence (acceptance: clock-in fails outside the geofence)', () => {
    const d = evaluateClockIn({ ...base, position: north(300), now: shiftStartsAt });
    expect(d.blocks).toEqual(['OUTSIDE_GEOFENCE']);
    expect(d.distanceM).toBe(300);
    expect(canRequestGeoException(d)).toBe(true);
  });

  it('BR-7 an approved geolocation exception allows the clock event', () => {
    expect(
      evaluateClockIn({
        ...base,
        position: north(300),
        now: shiftStartsAt,
        approvedGeoException: true,
      }).allowed,
    ).toBe(true);
  });

  it('N-4.5 an exception cannot fix a timing problem', () => {
    const d = evaluateClockIn({
      ...base,
      position: north(300),
      now: new Date('2027-03-10T06:00:00+05:00'),
    });
    expect(canRequestGeoException(d)).toBe(false);
  });

  it('blocks clock-in after the shift has ended', () => {
    expect(evaluateClockIn({ ...base, now: shiftEndsAt }).blocks).toEqual(['SHIFT_ENDED']);
  });
});

describe('N-4.2 / N-4.3 / N-4.4 / BR-8 clock out', () => {
  const template = ['arrival-check', 'home-safety', 'handover'];
  const base = {
    site,
    position: north(10),
    templateItemKeys: template,
    completedItemKeys: ['arrival-check', 'home-safety'],
    replacementRequired: false,
    reliefNurseClockedIn: false,
  };

  it('the handover item is only required for replacement-required shifts', () => {
    expect(requiredChecklistItems(template, false)).toEqual(['arrival-check', 'home-safety']);
    expect(requiredChecklistItems(template, true)).toEqual(template);
  });

  it('allows clock-out on site with the checklist complete', () => {
    expect(evaluateClockOut(base)).toMatchObject({ allowed: true, blocks: [] });
  });

  it('BR-8 blocks clock-out until all checklist items are complete', () => {
    const d = evaluateClockOut({ ...base, completedItemKeys: ['arrival-check'] });
    expect(d.blocks).toEqual(['CHECKLIST_INCOMPLETE']);
    expect(d.missingItems).toEqual(['home-safety']);
  });

  it('N-4.3 blocks clock-out off site', () => {
    expect(evaluateClockOut({ ...base, position: north(500) }).blocks).toEqual([
      'OUTSIDE_GEOFENCE',
    ]);
  });

  it('N-4.4 replacement-required: blocked until the relief nurse clocks in and handover is ticked', () => {
    const rr = { ...base, replacementRequired: true };
    expect(evaluateClockOut(rr).blocks).toEqual(['RELIEF_NOT_CLOCKED_IN', 'HANDOVER_NOT_TICKED']);
    expect(evaluateClockOut({ ...rr, reliefNurseClockedIn: true }).blocks).toEqual([
      'HANDOVER_NOT_TICKED',
    ]);
    expect(
      evaluateClockOut({
        ...rr,
        reliefNurseClockedIn: true,
        completedItemKeys: [...base.completedItemKeys, 'handover'],
      }).allowed,
    ).toBe(true);
  });
});

describe('N-4.4 relief shift', () => {
  const at = (h: number) => new Date(Date.UTC(2026, 11, 1, h));
  const shift = (
    id: string,
    start: number,
    end: number,
    status = 'SCHEDULED',
    episodeId = 'episode-1',
  ) => ({
    id,
    episodeId,
    startsAt: at(start),
    endsAt: at(end),
    status,
  });
  const current = shift('a', 0, 12);
  it('is the shift starting closest to this one’s end, within the handover window', () => {
    const relief = shift('b', 12, 24);
    expect(findReliefShift(current, [current, shift('c', 1, 13), relief])?.id).toBe('b');
  });
  it('ignores overlapping shifts that do not start near the end, and cancelled shifts', () => {
    expect(findReliefShift(current, [current, shift('c', 1, 13)])).toBeNull();
    expect(findReliefShift(current, [current, shift('b', 12, 24, 'CANCELLED')])).toBeNull();
  });
  it('accepts an early or late cover shift inside the window, not outside it', () => {
    expect(findReliefShift(current, [current, shift('b', 11, 23)])?.id).toBe('b');
    expect(findReliefShift(current, [current, shift('b', 13, 23)])?.id).toBe('b');
    expect(findReliefShift(current, [current, shift('b', 13, 23)], 30)).toBeNull();
  });
  it('must be on the same episode: a shift on another episode is never the relief', () => {
    const otherEpisode = shift('x', 12, 24, 'SCHEDULED', 'episode-2');
    expect(findReliefShift(current, [current, otherEpisode])).toBeNull();
    // Even when the other episode's shift is the closer match.
    const sameEpisodeLater = shift('b', 13, 24);
    expect(findReliefShift(current, [current, otherEpisode, sameEpisodeLater])?.id).toBe('b');
  });
});
