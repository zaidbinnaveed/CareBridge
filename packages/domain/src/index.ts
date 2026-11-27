// Business rules live here as pure, tested functions. UI and API code call
// them; they never re-implement them. State machines, the policy module
// (`policy/`), pay and approval rules arrive in later milestones.
export * from './go-live-gate';
