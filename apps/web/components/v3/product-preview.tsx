'use client';

import { useState } from 'react';
import { BrandSymbol } from './brand';
import { WorkspaceIcon, type WorkspaceIconName } from '../workspace-icon';

export const features = [
  {
    title: 'Schedule',
    icon: 'calendar',
    heading: 'Your assigned shifts',
    copy: 'Find upcoming assignments, see shift details and open the on-site clock flow from your schedule.',
    metric: 'Upcoming shifts',
    value: '03',
    rows: [
      ['Mon, Dec 14', 'Day shift', 'Assigned'],
      ['Wed, Dec 16', 'Day shift', 'Assigned'],
      ['Fri, Dec 18', 'Evening shift', 'Upcoming'],
    ],
  },
  {
    title: 'Credentials',
    icon: 'tasks',
    heading: 'Credential readiness',
    copy: 'Upload your required documents and see which credentials are verified, under review or due for renewal.',
    metric: 'Verified documents',
    value: '03 / 04',
    rows: [
      ['Licence', 'Verification complete', 'Verified'],
      ['CPR certification', 'Staff review complete', 'Verified'],
      ['TB documentation', 'Awaiting review', 'Submitted'],
    ],
  },
  {
    title: 'Timesheets',
    icon: 'pulse',
    heading: 'Your timesheets',
    copy: 'Review clocked hours, submit completed shifts and follow approval decisions through to sign-off.',
    metric: 'Latest timesheet',
    value: '8 hours',
    rows: [
      ['Dec 7', '8 hours', 'Approved'],
      ['Dec 9', '8 hours', 'In review'],
      ['Dec 11', '8 hours', 'Draft'],
    ],
  },
  {
    title: 'Payments',
    icon: 'pay',
    heading: 'Payment history',
    copy: 'See your authorized pay periods, understand holds and download remittance when it is available.',
    metric: 'Latest period',
    value: 'Dec 7–13',
    rows: [
      ['Dec 7–13', 'Current period', 'Pending'],
      ['Nov 30–Dec 6', 'Remittance available', 'Paid'],
      ['Nov 23–29', 'Remittance available', 'Paid'],
    ],
  },
] satisfies {
  title: string;
  icon: WorkspaceIconName;
  heading: string;
  copy: string;
  metric: string;
  value: string;
  rows: string[][];
}[];

export function ProductPreview({
  index = 0,
  compact = false,
}: {
  index?: number;
  compact?: boolean;
}) {
  const feature = features[index] ?? features[0]!;
  return (
    <div className="v3-product" data-compact={compact}>
      <div className="v3-product-chrome">
        <div aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <strong>CareBridge workspace</strong>
        <span>Illustrative preview</span>
      </div>
      <div className="v3-product-body">
        <div className="v3-product-sidebar" aria-hidden="true">
          <BrandSymbol />
          <WorkspaceIcon name="home" />
          {features.map((item) => (
            <span key={item.title} data-active={item === feature}>
              <WorkspaceIcon name={item.icon} />
            </span>
          ))}
        </div>
        <div className="v3-product-content" key={feature.title}>
          <p>Nursing Professional</p>
          <h3>{feature.heading}</h3>
          <div className="v3-product-metric">
            <span>
              <WorkspaceIcon name={feature.icon} />
              {feature.metric}
            </span>
            <strong>{feature.value}</strong>
          </div>
          <ul>
            {feature.rows.map(([date, name, status]) => (
              <li key={date}>
                <span>
                  <strong>{date}</strong>
                  <small>{name}</small>
                </span>
                <span>{status}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

export function ProductShowcase() {
  const [index, setIndex] = useState(0);
  const [replay, setReplay] = useState(0);
  const feature = features[index]!;
  return (
    <div className="v3-showcase-layout">
      <div className="v3-showcase-controls">
        <div role="group" aria-label="Choose a preview">
          {features.map((item, i) => (
            <button
              key={item.title}
              type="button"
              aria-pressed={index === i}
              onClick={() => setIndex(i)}
            >
              <WorkspaceIcon name={item.icon} />
              <span>{item.title}</span>
              <WorkspaceIcon name="arrow" />
            </button>
          ))}
        </div>
        <p key={feature.title} aria-live="polite">
          {feature.copy}
        </p>
        <button className="v3-replay" type="button" onClick={() => setReplay((count) => count + 1)}>
          Replay motion <WorkspaceIcon name="arrow" />
        </button>
      </div>
      <div className="v3-showcase-frame" data-feature={index}>
        {features.map((item, i) => (
          <div
            key={item.title}
            className={'v3-frame-color v3-frame-color-' + i}
            data-active={index === i}
            aria-hidden="true"
          />
        ))}
        <ProductPreview key={replay} index={index} />
      </div>
    </div>
  );
}
