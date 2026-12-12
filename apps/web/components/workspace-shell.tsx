'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { BrandSymbol } from './v3/brand';
import { Tooltip } from './v3/tooltip';
import { WorkspaceIcon, type WorkspaceIconName } from './workspace-icon';

export type WorkspaceLink = {
  href: string;
  label: string;
  icon?: WorkspaceIconName;
  also?: readonly string[];
};

const defaultIcons: Record<string, WorkspaceIconName> = {
  Leads: 'users',
  Episodes: 'pulse',
  Shifts: 'calendar',
  Timesheets: 'tasks',
  Tasks: 'tasks',
  Nurses: 'users',
  Dashboard: 'pulse',
  Reconciliation: 'pay',
  Configuration: 'tasks',
  Reports: 'tasks',
  'Staff users': 'users',
  'Referral partners': 'users',
  'Timesheet approvals': 'tasks',
  Payouts: 'pay',
  Jobs: 'tasks',
  'Audit log': 'lock',
  'Geolocation exceptions': 'location',
};

export function WorkspaceShell({
  portal,
  title,
  accountLabel,
  accountName,
  links,
  notices,
  controls,
  banner,
  mobileBar,
  children,
}: {
  portal: 'nurse' | 'ops' | 'admin' | 'family' | 'partner';
  title: string;
  accountLabel: string;
  accountName?: string;
  links: readonly WorkspaceLink[];
  notices?: ReactNode;
  controls: ReactNode;
  banner?: ReactNode;
  mobileBar?: ReactNode;
  children: ReactNode;
}) {
  const path = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const home = '/' + portal;
  const current =
    links.find(
      (item) =>
        path === item.href ||
        (item.href !== home && path.startsWith(item.href + '/')) ||
        item.also?.some((prefix) => path === prefix || path.startsWith(prefix + '/')),
    ) ?? links[0];

  function closePopover(event: KeyboardEvent<HTMLDetailsElement>) {
    if (event.key !== 'Escape' || !event.currentTarget.open) return;
    event.currentTarget.open = false;
    event.currentTarget.querySelector('summary')?.focus();
  }

  function navigation(close = false) {
    return (
      <nav
        aria-label={close ? 'Mobile workspace' : 'Workspace'}
        className="workspace-navigation"
        data-component="CB-U09"
      >
        <ul>
          {links.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={item === current ? 'page' : undefined}
                className="workspace-nav-link"
                title={collapsed && !close ? item.label : undefined}
                onClick={() => {
                  if (close) dialog.current?.close();
                }}
              >
                <WorkspaceIcon name={item.icon ?? defaultIcons[item.label] ?? 'home'} />
                <span>{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    );
  }

  const mark = (
    <Link href={home} className="workspace-brand" aria-label={'CareBridge ' + title}>
      <BrandSymbol />
      <strong>CareBridge</strong>
    </Link>
  );

  return (
    <div className="workspace-shell" data-workspace={portal} data-collapsed={collapsed}>
      <aside className="workspace-rail">
        {mark}
        <p className="workspace-portal-name">{title}</p>
        {navigation()}
        <button
          className="workspace-collapse"
          type="button"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          <WorkspaceIcon name="panel" />
          <span>{collapsed ? 'Expand sidebar' : 'Collapse sidebar'}</span>
        </button>
      </aside>
      <div className="workspace-body">
        <header className="workspace-topbar">
          <div className="workspace-context">
            <button
              type="button"
              className="workspace-icon-button workspace-mobile-trigger"
              aria-label="Open workspace navigation"
              onClick={() => dialog.current?.showModal()}
            >
              <WorkspaceIcon name="menu" />
            </button>
            <nav aria-label="Breadcrumb">
              <ol className="workspace-breadcrumb">
                <li>{title}</li>
                {current && <li aria-current="page">{current.label}</li>}
              </ol>
            </nav>
          </div>
          <div className="workspace-actions">
            {notices && (
              <details className="workspace-popover" onKeyDown={closePopover}>
                <summary className="workspace-icon-button" aria-label="Notifications">
                  <Tooltip text="Nurse alerts">
                    {(id) => (
                      <span aria-describedby={id}>
                        <WorkspaceIcon name="bell" />
                      </span>
                    )}
                  </Tooltip>
                </summary>
                <div className="workspace-popover-content">{notices}</div>
              </details>
            )}
            <details className="workspace-popover" onKeyDown={closePopover}>
              <summary className="workspace-account" aria-label="Account menu">
                <span className="workspace-avatar" aria-hidden="true">
                  {(accountName ?? accountLabel).trim().slice(0, 1).toUpperCase()}
                </span>
                <span className="workspace-account-name">{accountName ?? accountLabel}</span>
                <WorkspaceIcon name="chevron" />
              </summary>
              <div className="workspace-popover-content workspace-account-content">
                {accountName && <p className="font-semibold">{accountName}</p>}
                <p className="text-sm text-muted">{accountLabel}</p>
                {controls}
              </div>
            </details>
          </div>
        </header>
        <main id="main" className="workspace-main">
          {banner && <div className="workspace-banner">{banner}</div>}
          {children}
        </main>
      </div>
      <dialog ref={dialog} className="workspace-drawer" aria-labelledby="workspace-drawer-heading">
        <div className="workspace-drawer-top">
          <h2 id="workspace-drawer-heading">{title}</h2>
          <button
            type="button"
            className="workspace-icon-button"
            aria-label="Close workspace navigation"
            onClick={() => dialog.current?.close()}
          >
            <WorkspaceIcon name="close" />
          </button>
        </div>
        {navigation(true)}
      </dialog>
      {mobileBar}
    </div>
  );
}
