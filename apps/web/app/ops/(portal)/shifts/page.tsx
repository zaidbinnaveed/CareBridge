import { shifts } from '@carebridge/app';
import { ROLE_TIER_RANK, type NurseRoleTier } from '@carebridge/domain';
import { Badge, Card, CardTitle, EmptyState, PageHeader, Stat } from '@carebridge/ui';
import { NoAccess, readOrForbidden, staffSettings } from '@/components/staff/access';
import { DocumentationButton } from '@/components/staff/documentation-button';
import { ShiftAssign } from '@/components/staff/shift-assign';
import { ShiftCreateForm } from '@/components/staff/shift-create-form';
import { formatDateTime, formatTime, wallTimeNow } from '@/lib/format';
import { SHIFT_STATUS, labelOf } from '@/lib/labels';
import { staffPage } from '@/server/page';

export default async function OpsShiftsPage({
  searchParams,
}: {
  searchParams: Promise<{ episode?: string }>;
}) {
  const { episode } = await searchParams;
  const selectedEpisode =
    typeof episode === 'string' && /^[0-9a-f-]{36}$/i.test(episode) ? episode : undefined;
  const ctx = await staffPage('ops');
  const tz = (await staffSettings(ctx)).settings.businessTimeZone;
  const [episodes, list, nurses] = await Promise.all([
    readOrForbidden(() => shifts.listEpisodes(ctx)),
    readOrForbidden(() =>
      shifts.listStaffShifts(ctx, selectedEpisode ? { episodeId: selectedEpisode } : {}),
    ),
    readOrForbidden(() => shifts.listAssignableNurses(ctx)),
  ]);
  const isCc = ctx.principal.actor.roles.includes('CARE_COORDINATOR');
  const canDoc =
    isCc || ctx.principal.actor.roles.some((r) => r === 'CLINICAL_EXEC' || r === 'OPS_EXEC');
  // Default start: the next whole hour in the business time zone.
  const now = wallTimeNow(tz, new Date(ctx.now().getTime() + 60 * 60 * 1000));
  const defaultStart = `${now.slice(0, 14)}00`;
  const nowMs = ctx.now().getTime();
  const ordered = (list ?? []).slice().sort((a, b) => {
    const aPast = Date.parse(a.endsAt) <= nowMs ? 1 : 0;
    const bPast = Date.parse(b.endsAt) <= nowMs ? 1 : 0;
    return aPast - bPast || Date.parse(a.startsAt) - Date.parse(b.startsAt);
  });

  return (
    <>
      <PageHeader
        title="Shifts"
        description="Create shifts on Active episodes and assign Bench Approved nurses."
      />
      <div className="space-y-6">
        {isCc && episodes ? (
          <Card className="ops-banner space-y-3">
            <CardTitle>New shift</CardTitle>
            <ShiftCreateForm
              episodes={episodes
                .filter(
                  (e) => e.stage === 'ACTIVE' && e.coordinatorId === ctx.principal.staffUserId,
                )
                .map((e) => ({ id: e.id, label: `${e.episodeCode} · ${e.patientLabel}` }))}
              defaultEpisodeId={selectedEpisode}
              timeZone={tz}
              defaultStart={defaultStart}
            />
          </Card>
        ) : null}
        {list === null ? (
          <NoAccess />
        ) : ordered.length === 0 ? (
          <EmptyState title="No shifts yet" />
        ) : (
          <ul className="space-y-3">
            {ordered.map((s) => {
              const st = labelOf(SHIFT_STATUS, s.status);
              return (
                <li key={s.id}>
                  <Card
                    aria-label={`Shift ${s.episodeCode}, ${formatDateTime(s.startsAt, tz)}`}
                    className="space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-semibold">
                          {s.episodeCode} · {s.patientLabel}
                        </h2>
                        <p className="text-sm text-muted">
                          {formatDateTime(s.startsAt, tz)} to {formatTime(s.endsAt, tz)} ·{' '}
                          {s.roleTier}
                          {s.replacementRequired ? ' · relief handover required' : ''}
                        </p>
                      </div>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <Stat label="Nurse" value={s.assignee?.displayName ?? 'Unassigned'} />
                      <Stat
                        label="Clocked in"
                        value={s.clockedInAt ? formatTime(s.clockedInAt, tz) : '—'}
                      />
                      <Stat
                        label="Clocked out"
                        value={s.clockedOutAt ? formatTime(s.clockedOutAt, tz) : '—'}
                      />
                      <Stat
                        label="Documentation"
                        value={s.documentationComplete ? 'Complete' : 'Not yet'}
                      />
                    </dl>
                    {isCc &&
                    !s.assignee &&
                    s.status === 'SCHEDULED' &&
                    Date.parse(s.endsAt) > nowMs ? (
                      <ShiftAssign
                        shiftId={s.id}
                        shiftTier={s.roleTier}
                        // Exact tier first; a higher tier only with a recorded override (never lower).
                        nurses={(nurses ?? [])
                          .filter(
                            (n) =>
                              ROLE_TIER_RANK[n.roleTier as NurseRoleTier] >=
                              ROLE_TIER_RANK[s.roleTier as NurseRoleTier],
                          )
                          .sort(
                            (a, b) =>
                              Number(a.roleTier !== s.roleTier) - Number(b.roleTier !== s.roleTier),
                          )}
                      />
                    ) : null}
                    {canDoc && s.status === 'COMPLETED' && !s.documentationComplete ? (
                      <DocumentationButton shiftId={s.id} />
                    ) : null}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
