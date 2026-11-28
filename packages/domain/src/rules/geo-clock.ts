/**
 * Geofenced clock in / out: BR-7, BR-8, N-4.1 to N-4.5.
 *
 * Clock in and out require a location inside the geofence of the service
 * address (default radius 150 m, SystemSetting `clock.geofenceRadiusM`) or an
 * approved geolocation exception. Clock-in opens a configurable window before
 * the shift starts (default 15 min). Clock-out also needs the checklist done
 * and, for replacement-required shifts, the relief nurse clocked in and the
 * handover item ticked.
 */

export interface LatLng {
  readonly lat: number;
  readonly lng: number;
}

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres (haversine). */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const DEFAULT_GEOFENCE_RADIUS_M = 150;
export const DEFAULT_CLOCK_WINDOW_MIN = 15;

export interface GeofenceResult {
  readonly inside: boolean;
  /** Rounded to whole metres (stored on ClockEvent.distanceM). */
  readonly distanceM: number;
}

export function checkGeofence(
  site: LatLng,
  position: LatLng,
  radiusM: number = DEFAULT_GEOFENCE_RADIUS_M,
): GeofenceResult {
  const distanceM = Math.round(haversineMeters(site, position));
  return { inside: distanceM <= radiusM, distanceM };
}

export type ClockInBlock = 'OUTSIDE_GEOFENCE' | 'TOO_EARLY' | 'SHIFT_ENDED';

export interface ClockInInput {
  readonly now: Date;
  readonly shiftStartsAt: Date;
  readonly shiftEndsAt: Date;
  readonly site: LatLng;
  readonly position: LatLng;
  readonly radiusM?: number;
  readonly windowBeforeStartMin?: number;
  /** An approved geolocation exception for this clock event (BR-7). */
  readonly approvedGeoException?: boolean;
}

export interface ClockDecision<B extends string> {
  readonly allowed: boolean;
  readonly blocks: B[];
  readonly distanceM: number;
}

/** N-4.1 / BR-7. */
export function evaluateClockIn(input: ClockInInput): ClockDecision<ClockInBlock> {
  const window = input.windowBeforeStartMin ?? DEFAULT_CLOCK_WINDOW_MIN;
  const geo = checkGeofence(input.site, input.position, input.radiusM);
  const blocks: ClockInBlock[] = [];
  if (!geo.inside && !input.approvedGeoException) blocks.push('OUTSIDE_GEOFENCE');
  if (input.now.getTime() < input.shiftStartsAt.getTime() - window * 60_000)
    blocks.push('TOO_EARLY');
  if (input.now.getTime() >= input.shiftEndsAt.getTime()) blocks.push('SHIFT_ENDED');
  return { allowed: blocks.length === 0, blocks, distanceM: geo.distanceM };
}

/**
 * N-4.5: a geolocation exception request makes sense only when the geofence
 * is the sole reason a clock event is blocked (GPS drift), not timing.
 */
export function canRequestGeoException(decision: ClockDecision<string>): boolean {
  return decision.blocks.length === 1 && decision.blocks[0] === 'OUTSIDE_GEOFENCE';
}

export const HANDOVER_ITEM_KEY = 'handover';

/**
 * Checklist items required for this shift. The handover item only applies to
 * replacement-required shifts.
 */
export function requiredChecklistItems(
  templateItemKeys: readonly string[],
  replacementRequired: boolean,
  handoverItemKey: string = HANDOVER_ITEM_KEY,
): string[] {
  return templateItemKeys.filter((k) => replacementRequired || k !== handoverItemKey);
}

export type ClockOutBlock =
  'OUTSIDE_GEOFENCE' | 'CHECKLIST_INCOMPLETE' | 'RELIEF_NOT_CLOCKED_IN' | 'HANDOVER_NOT_TICKED';

export interface ClockOutInput {
  readonly site: LatLng;
  readonly position: LatLng;
  readonly radiusM?: number;
  readonly approvedGeoException?: boolean;
  readonly templateItemKeys: readonly string[];
  readonly completedItemKeys: readonly string[];
  readonly replacementRequired: boolean;
  /** The relief nurse for the next shift has clocked in (N-4.4). */
  readonly reliefNurseClockedIn: boolean;
  readonly handoverItemKey?: string;
}

/** N-4.2, N-4.3, N-4.4 / BR-7, BR-8. */
export function evaluateClockOut(
  input: ClockOutInput,
): ClockDecision<ClockOutBlock> & { readonly missingItems: string[] } {
  const handoverKey = input.handoverItemKey ?? HANDOVER_ITEM_KEY;
  const geo = checkGeofence(input.site, input.position, input.radiusM);
  const required = requiredChecklistItems(
    input.templateItemKeys,
    input.replacementRequired,
    handoverKey,
  );
  const done = new Set(input.completedItemKeys);
  const missingItems = required.filter((k) => !done.has(k));

  const blocks: ClockOutBlock[] = [];
  if (!geo.inside && !input.approvedGeoException) blocks.push('OUTSIDE_GEOFENCE');
  const nonHandoverMissing = missingItems.filter((k) => k !== handoverKey);
  if (nonHandoverMissing.length > 0) blocks.push('CHECKLIST_INCOMPLETE');
  if (input.replacementRequired) {
    if (!input.reliefNurseClockedIn) blocks.push('RELIEF_NOT_CLOCKED_IN');
    if (!done.has(handoverKey)) blocks.push('HANDOVER_NOT_TICKED');
  }
  return { allowed: blocks.length === 0, blocks, distanceM: geo.distanceM, missingItems };
}

/**
 * N-4.4: the relief shift for a replacement-required shift is the
 * non-cancelled shift on the same episode whose start is closest to this
 * shift's END, within the handover window (SystemSetting
 * `clock.handoverWindowMin`, default 60 min) either side. Other overlapping
 * shifts on the episode are not the relief, and a shift on ANY OTHER episode
 * never is, even if the caller passes one in (owner decision 2026-11-28).
 */
export function findReliefShift<
  S extends {
    readonly id: string;
    readonly episodeId: string;
    readonly startsAt: Date;
    readonly endsAt: Date;
    readonly status: string;
  },
>(current: S, episodeShifts: readonly S[], handoverWindowMin = 60): S | null {
  const end = current.endsAt.getTime();
  const window = handoverWindowMin * 60_000;
  const candidates = episodeShifts
    .filter(
      (s) =>
        s.id !== current.id &&
        s.episodeId === current.episodeId &&
        s.status !== 'CANCELLED' &&
        Math.abs(s.startsAt.getTime() - end) <= window,
    )
    .sort(
      (a, b) =>
        Math.abs(a.startsAt.getTime() - end) - Math.abs(b.startsAt.getTime() - end) ||
        a.startsAt.getTime() - b.startsAt.getTime(),
    );
  return candidates[0] ?? null;
}
