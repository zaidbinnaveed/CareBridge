import type { ComponentProps } from 'react';
import { Input } from '@carebridge/ui';

export function SearchField(props: ComponentProps<'input'>) {
  return (
    <span className="v3-search" data-component="CB-U03">
      <Input {...props} type="search" />
      <svg
        width="16"
        height="16"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden="true"
      >
        <circle cx="8.5" cy="8.5" r="5" />
        <path d="m12 12 4.5 4.5" />
      </svg>
      <i aria-hidden="true" />
    </span>
  );
}
