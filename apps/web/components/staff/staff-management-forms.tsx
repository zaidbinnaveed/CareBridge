'use client';

import { ROLE_KEYS, type RoleKey } from '@carebridge/domain';
import { Field, Input, Select } from '@carebridge/ui';
import { useId, type ComponentProps } from 'react';
import { ROLE } from '@/lib/labels';
import { field, ManagementForm } from './management-action';

function StaffField({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  const id = useId();
  return (
    <Field id={id} label={label}>
      <Input id={id} {...props} />
    </Field>
  );
}

function RoleOptions({ selected = [], clinical }: { selected?: RoleKey[]; clinical: boolean }) {
  return (
    <fieldset className="grid gap-2 sm:grid-cols-2">
      <legend className="font-medium">Staff roles</legend>
      {ROLE_KEYS.filter((role) => clinical || role !== 'CLINICAL_EXEC').map((role) => (
        <label key={role} className="flex items-center gap-2">
          <input
            type="checkbox"
            name="roles"
            value={role}
            defaultChecked={selected.includes(role)}
          />
          {ROLE[role] ?? role}
        </label>
      ))}
    </fieldset>
  );
}

export function ProvisionStaff({ clinical }: { clinical: boolean }) {
  return (
    <ManagementForm
      label="Provision staff account"
      clear
      build={(form) => ({
        action: 'provision',
        firstName: field(form, 'firstName'),
        lastName: field(form, 'lastName'),
        email: field(form, 'email'),
        password: field(form, 'password'),
        roles: form.getAll('roles'),
      })}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <StaffField label="First name" name="firstName" autoComplete="off" required />
        <StaffField label="Last name" name="lastName" autoComplete="off" required />
        <StaffField label="Staff email" name="email" type="email" autoComplete="off" required />
        <StaffField
          label="Initial password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          required
        />
      </div>
      <RoleOptions clinical={clinical} />
    </ManagementForm>
  );
}

export function UpdateStaff({
  id,
  active,
  roles,
  clinical,
  coordinators,
}: {
  id: string;
  active: boolean;
  roles: RoleKey[];
  clinical: boolean;
  coordinators: { id: string; name: string }[];
}) {
  const selectId = useId();
  return (
    <ManagementForm
      label="Save staff access"
      build={(form) => ({
        action: 'updateStaff',
        id,
        active: form.has('active'),
        roles: form.getAll('roles'),
        transferTo: field(form, 'transferTo') || undefined,
      })}
    >
      <RoleOptions clinical={clinical} selected={roles} />
      <label className="block">
        <input type="checkbox" name="active" defaultChecked={active} /> Active account
      </label>
      <Field label="Transfer open work if access is removed" id={selectId}>
        <Select id={selectId} name="transferTo" defaultValue="">
          <option value="">Choose a replacement if needed</option>
          {coordinators
            .filter((row) => row.id !== id)
            .map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
        </Select>
      </Field>
    </ManagementForm>
  );
}

export function DelegateApproval({ id }: { id: string }) {
  return (
    <ManagementForm
      label="Save reconciliation delegation"
      build={(form) => ({
        action: 'delegate',
        id,
        days: Number(field(form, 'days')),
      })}
    >
      <StaffField
        label="Backup approval duration in days (0 revokes)"
        name="days"
        type="number"
        min={0}
        max={30}
        defaultValue={7}
        required
      />
    </ManagementForm>
  );
}
