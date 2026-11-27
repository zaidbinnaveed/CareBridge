// @carebridge/db: Prisma schema, migrations, seed and the database client.
//
// Intentionally empty in M0. The full schema arrives in M1.
// Hard rule: no table may ever have columns for clinical content (diagnoses,
// medications, vitals, allergies, labs, clinical notes, care-plan text).
// From the clinical record system we store only flags and timestamps.
export {};
