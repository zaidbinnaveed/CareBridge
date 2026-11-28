import { describe, expect, it } from 'vitest';
import { MemoryStore } from './store.ts';

describe('in-memory repositories behave like the database', () => {
  it('rolls back every write (and its audit entry) when a transaction throws', async () => {
    const store = new MemoryStore();
    const repos = store.repositories;
    await expect(
      repos.transaction(async () => {
        await repos.audit.append({
          occurredAt: new Date(),
          actorType: 'SYSTEM',
          actorStaffId: null,
          actorPortalAccountId: null,
          action: 'x',
          entityType: 'X',
          entityId: null,
          before: null,
          after: null,
          ipAddress: null,
          userAgent: null,
          requestId: null,
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await repos.audit.list()).toEqual([]);
  });

  it('serializes concurrent transactions', async () => {
    const store = new MemoryStore();
    const order: string[] = [];
    const slow = store.transaction(async () => {
      order.push('a-start');
      await new Promise((r) => setTimeout(r, 20));
      order.push('a-end');
    });
    const fast = store.transaction(async () => {
      order.push('b');
    });
    await Promise.all([slow, fast]);
    expect(order).toEqual(['a-start', 'a-end', 'b']);
  });

  it('nested transactions join the outer one', async () => {
    const store = new MemoryStore();
    await expect(store.transaction(() => store.transaction(async () => 42))).resolves.toBe(42);
  });

  it('the audit log has no update or delete', () => {
    const repos = new MemoryStore().repositories;
    expect(Object.keys(repos.audit).sort()).toEqual(['append', 'list']);
  });

  it('enforces unique emails case-insensitively and one current assignment per shift', async () => {
    const store = new MemoryStore();
    const t = store.t;
    const staff = {
      firstName: 'A',
      lastName: 'B',
      status: 'ACTIVE' as const,
      roles: [],
      passwordHash: null,
      mfaSecretEnc: null,
      mfaEnabledAt: null,
      mfaLastStep: null,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      deletedAt: null,
    };
    t.staffUsers.insert({ ...staff, email: 'a@x.test' });
    expect(() => t.staffUsers.insert({ ...staff, email: 'A@X.test' })).toThrow(/duplicate email/);
    const a = {
      shiftId: 's1',
      assignedById: 'x',
      status: 'ASSIGNED' as const,
      assignedAt: new Date(),
      releasedAt: null,
      releaseReason: null,
      tierOverrideReason: null,
    };
    t.assignments.insert({ ...a, nurseId: 'n1' });
    expect(() => t.assignments.insert({ ...a, nurseId: 'n2' })).toThrow(/current assignment/);
    expect(() => t.assignments.insert({ ...a, nurseId: 'n2', status: 'RELEASED' })).not.toThrow();
  });

  it('enforces the shift length CHECK (BR-6)', () => {
    const t = new MemoryStore().t;
    const base = {
      episodeId: 'e',
      roleTier: 'RN' as const,
      checklistTemplateId: null,
      replacementRequired: false,
      status: 'SCHEDULED' as const,
      documentationComplete: false,
      documentationCompleteAt: null,
      deletedAt: null,
    };
    const start = new Date('2026-12-01T00:00:00Z');
    expect(() =>
      t.shifts.insert({ ...base, startsAt: start, endsAt: new Date('2026-12-01T07:59:00Z') }),
    ).toThrow(/BR-6/);
  });
});
