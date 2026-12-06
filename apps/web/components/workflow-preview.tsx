'use client';

import { useState } from 'react';

const PREVIEW = [
  {
    tab: 'Onboarding',
    title: 'Your credentials',
    description: 'See what the team has verified and what still needs your attention.',
    rows: [
      ['Nursing licence', 'Verified'],
      ['CPR certification', 'Verified'],
      ['Privacy acknowledgement', 'Ready to sign'],
    ],
  },
  {
    tab: 'Shifts',
    title: 'Your next shift',
    description: 'Review your assignment and the steps you need to complete on site.',
    rows: [
      ['Home nursing visit', '08:00–16:00'],
      ['Arrival checklist', '2 items'],
      ['Clock in', 'On-site check'],
    ],
  },
  {
    tab: 'Payments',
    title: 'Your pay',
    description: 'See approval and payout status and download your remittance.',
    rows: [
      ['Timesheet', 'Approved'],
      ['Payout', 'Ready'],
      ['Remittance', 'PDF summary'],
    ],
  },
] as const;

export function WorkflowPreview() {
  const [selected, setSelected] = useState(0);
  const [replay, setReplay] = useState(0);
  const preview = PREVIEW[selected]!;

  return (
    <div className="care-demo">
      <div className="care-demo-controls">
        <p className="care-kicker">Interactive portal preview</p>
        <div className="care-demo-tabs" role="group" aria-label="Choose a preview">
          {PREVIEW.map(({ tab }, index) => (
            <button
              key={tab}
              type="button"
              aria-pressed={selected === index}
              onClick={() => setSelected(index)}
            >
              {tab}
            </button>
          ))}
        </div>
        <p className="care-demo-description">{preview.description}</p>
        <button type="button" className="care-demo-replay" onClick={() => setReplay((n) => n + 1)}>
          <span aria-hidden="true">↻</span> Replay motion
        </button>
      </div>
      <div className="care-demo-stage" aria-label="Sample portal screen">
        <div className="care-demo-card" key={`${selected}-${replay}`} aria-live="polite">
          <div className="care-demo-card-top">
            <span>CareBridge / {preview.tab}</span>
            <span>Sample</span>
          </div>
          <h3>{preview.title}</h3>
          <ul>
            {preview.rows.map(([label, value], index) => (
              <li key={label} style={{ animationDelay: `${200 + index * 170}ms` }}>
                <span>{label}</span>
                <strong>{value}</strong>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
