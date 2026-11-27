// @carebridge/ui: shared presentational components for every portal.
// Tailwind + shadcn/ui are planned here; M0 ships only a placeholder.

export interface PortalPlaceholderProps {
  /** Portal name shown as the page heading. */
  readonly portal: string;
  /** Roadmap phase in which this portal gets real screens. */
  readonly phase: number;
}

export function PortalPlaceholder({ portal, phase }: PortalPlaceholderProps) {
  return (
    <main>
      <h1>{portal}</h1>
      <p>Placeholder. Screens for this portal are built in Phase {phase}.</p>
    </main>
  );
}
