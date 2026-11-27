// The five portals, each a top-level route with its own layout.
// Phase numbers follow the master plan's phased roadmap.
export const PORTALS = [
  { path: '/nurse', name: 'Nursing Professional Portal', phase: 1 },
  { path: '/ops', name: 'Operations Portal', phase: 2 },
  { path: '/admin', name: 'Admin / Management Portal', phase: 3 },
  { path: '/family', name: 'Patient / Family Portal', phase: 4 },
  { path: '/partner', name: 'Referral Partner Portal', phase: 5 },
] as const;
