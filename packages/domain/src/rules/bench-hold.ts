/**
 * BR-4: Bench Hold mid-episode. The current shift may finish; future
 * assignments are released and a re-staffing Task is created for the Care
 * Coordinator of each affected episode.
 */
import type { AssignmentStatus } from '../enums.ts';

export interface AssignmentFacts {
  readonly assignmentId: string;
  readonly episodeId: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly status: AssignmentStatus;
}

export interface BenchHoldImpact {
  /** Shift in progress right now: allowed to finish. */
  readonly keepAssignmentIds: string[];
  /** Future shifts: released. */
  readonly releaseAssignmentIds: string[];
  /** One re-staffing Task per episode that lost a future shift. */
  readonly restaffEpisodeIds: string[];
}

export function benchHoldImpact(
  assignments: readonly AssignmentFacts[],
  now: Date,
): BenchHoldImpact {
  const active = assignments.filter((a) => a.status === 'ASSIGNED');
  const t = now.getTime();
  const keep = active.filter((a) => a.startsAt.getTime() <= t && t < a.endsAt.getTime());
  const release = active.filter((a) => a.startsAt.getTime() > t);
  return {
    keepAssignmentIds: keep.map((a) => a.assignmentId),
    releaseAssignmentIds: release.map((a) => a.assignmentId),
    restaffEpisodeIds: [...new Set(release.map((a) => a.episodeId))],
  };
}
