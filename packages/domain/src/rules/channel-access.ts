/**
 * BR-15 / N-3.4: a nurse can read (and post to) an episode channel only while
 * holding a current assignment on that episode; access ends when the
 * assignment ends (released or completed).
 */
import type { AssignmentStatus } from '../enums.ts';

export interface NurseAssignmentRef {
  readonly nurseId: string;
  readonly episodeId: string;
  readonly status: AssignmentStatus;
}

export function canNurseAccessEpisodeChannel(
  nurseId: string,
  episodeId: string,
  assignments: readonly NurseAssignmentRef[],
): boolean {
  return assignments.some(
    (a) => a.nurseId === nurseId && a.episodeId === episodeId && a.status === 'ASSIGNED',
  );
}

/** Nurse IDs with a current assignment on the episode (feeds policy `patient.view`). */
export function currentNurseIdsForEpisode(
  episodeId: string,
  assignments: readonly NurseAssignmentRef[],
): string[] {
  return [
    ...new Set(
      assignments
        .filter((a) => a.episodeId === episodeId && a.status === 'ASSIGNED')
        .map((a) => a.nurseId),
    ),
  ];
}
