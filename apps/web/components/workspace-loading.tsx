import { Skeleton } from '@carebridge/ui';

type Variant = 'dashboard' | 'credentials' | 'schedule' | 'timesheets' | 'profile' | 'payments';

export function WorkspaceLoading({ variant = 'dashboard' }: { variant?: Variant }) {
  return (
    <div
      className="workspace-loading"
      role="status"
      aria-busy="true"
      data-component="CB-U10"
      data-variant={variant}
    >
      <span className="sr-only">Loading {variant === 'dashboard' ? 'workspace' : variant}</span>
      <Skeleton className="h-9 w-4/12 min-w-28" />
      <Skeleton className="h-4 w-6/12" />
      {variant === 'dashboard' || variant === 'credentials' ? (
        <div className="dashboard-grid mt-4">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      ) : (
        <div className="v3-skeleton-records">
          {variant === 'schedule' && <Skeleton className="h-10 w-48" />}
          {variant === 'payments' && <Skeleton className="h-32" />}
          {Array.from({ length: variant === 'timesheets' ? 5 : 3 }, (_, index) => (
            <Skeleton key={index} className={variant === 'profile' ? 'h-12 w-4/5' : 'h-12'} />
          ))}
        </div>
      )}
    </div>
  );
}
