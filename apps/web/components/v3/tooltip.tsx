'use client';

import { useId, useState, type ReactNode } from 'react';

export function Tooltip({ text, children }: { text: string; children: (id: string) => ReactNode }) {
  const id = useId();
  const [dismissed, setDismissed] = useState(false);
  return (
    <span
      className="v3-tooltip"
      data-component="CB-U11"
      data-dismissed={dismissed}
      onMouseEnter={() => setDismissed(false)}
      onFocus={() => setDismissed(false)}
      onBlur={() => setDismissed(false)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setDismissed(true);
      }}
    >
      {children(id)}
      <span id={id} role="tooltip">
        {text}
      </span>
    </span>
  );
}
