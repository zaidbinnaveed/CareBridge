import Image from 'next/image';
import Link from 'next/link';
import { AmbientMotion } from '@/components/v3/ambient-motion';
import {
  ArchitecturalGrid,
  BrandSymbol,
  ConnectionPaths,
  PrimaryLink,
  Wordmark,
} from '@/components/v3/brand';
import { MarketingNavigation, MotionPreference, Reveal } from '@/components/v3/marketing-controls';
import { ProductPreview, ProductShowcase } from '@/components/v3/product-preview';
import { WorkspaceIcon, type WorkspaceIconName } from '@/components/workspace-icon';
import { PORTALS } from './portals';

const capabilities = [
  ['tasks', 'Credential readiness'],
  ['calendar', 'Shift coordination'],
  ['message', 'Team communication'],
  ['pulse', 'Timesheet approvals'],
  ['pay', 'Payment visibility'],
] satisfies [WorkspaceIconName, string][];

const portalDetails = [
  ['Nursing Professional', 'Get credentialed, work shifts and follow your pay.'],
  ['Operations', 'Coordinate intake, episodes and staffing.'],
  ['Administration & Management', 'Review approvals, reconciliation and reports.'],
  ['Patient & Family', 'Review the household schedule, agreements and billing.'],
  ['Referral Partner', 'Submit referrals and follow their milestones.'],
];

const journey = [
  ['Get ready', 'Complete your profile, upload credentials and sign the required agreements.'],
  ['Get assigned', 'See assigned shifts, service addresses and operational instructions.'],
  ['Work the shift', 'Clock in on site, follow the checklist and complete any required handover.'],
  ['Submit your time', 'Review clocked hours and follow the timesheet through approval.'],
  ['Follow your pay', 'Check payout status, reasons for holds and available remittances.'],
];

export default function HomePage() {
  return (
    <div className="v3-home">
      <MarketingNavigation />
      <AmbientMotion />
      <main id="main">
        <section className="v3-hero" data-ambient="playing" aria-labelledby="hero-heading">
          <div className="v3-hero-art" aria-hidden="true" />
          <ArchitecturalGrid />
          <ConnectionPaths />
          <div className="v3-wrap v3-hero-inner">
            <div className="v3-hero-copy">
              <p className="v3-eyebrow">
                <i /> Home nursing operations
              </p>
              <h1 id="hero-heading">
                <span>The infrastructure</span> <span>behind better</span> <span>home care.</span>
              </h1>
              <p className="v3-hero-intro">
                CareBridge connects nursing professionals, operations teams and families in one
                system for coordinating care at home.
              </p>
              <div className="v3-hero-actions">
                <PrimaryLink href="/nurse/sign-up" light>
                  Apply as a nurse
                </PrimaryLink>
                <a href="#workflow" className="v3-hero-secondary">
                  Explore the platform <WorkspaceIcon name="arrow" />
                </a>
              </div>
            </div>
            <div className="v3-hero-product">
              <ProductPreview compact />
              <div className="v3-hero-overlay">
                <span>
                  <WorkspaceIcon name="tasks" />
                </span>
                <div>
                  <strong>Credential readiness</strong>
                  <small>Example · Documents under review</small>
                </div>
              </div>
            </div>
          </div>
        </section>
        <div className="v3-capabilities">
          <ul className="v3-wrap">
            {capabilities.map(([icon, label]) => (
              <li key={label}>
                <WorkspaceIcon name={icon} />
                {label}
              </li>
            ))}
          </ul>
        </div>
        <section className="v3-overview" id="platform" aria-labelledby="overview-heading">
          <Reveal className="v3-wrap v3-overview-inner">
            <div>
              <p className="v3-eyebrow">
                <i /> The platform
              </p>
              <h2 id="overview-heading">
                A clear line from
                <br />
                readiness to delivery.
              </h2>
            </div>
            <div>
              <p>
                CareBridge gives each team a workspace for their part of home nursing. Staff verify
                credentials and assign shifts. Nurses complete on-site workflows, submit time and
                track pay. Families and referral partners follow the updates relevant to them.
              </p>
              <a className="v3-text-link" href="#portals">
                Find your workspace <WorkspaceIcon name="arrow" />
              </a>
            </div>
          </Reveal>
        </section>
        <section className="v3-showcase" id="workflow" aria-labelledby="workflow-heading">
          <ArchitecturalGrid />
          <Reveal className="v3-wrap v3-showcase-inner">
            <p className="v3-eyebrow">
              <i /> Inside the nursing portal
            </p>
            <h2 id="workflow-heading">
              Your workday,
              <br />
              connected.
            </h2>
            <ProductShowcase />
          </Reveal>
        </section>
        <section className="v3-editorial" aria-labelledby="editorial-heading">
          <Reveal className="v3-wrap v3-editorial-inner">
            <div className="v3-editorial-photo">
              <Image
                src="/images/carebridge-home-visit.webp"
                alt="A nurse in navy scrubs talking with an older woman at home"
                fill
                sizes="(max-width: 760px) 100vw, 60vw"
              />
            </div>
            <div>
              <p className="v3-eyebrow">
                <i /> Care at home
              </p>
              <h2 id="editorial-heading">Better coordination for the people behind each visit.</h2>
              <p>
                Nurses can check where to go and what a shift requires. Families can see the
                schedule and reach their coordinator. Staff can follow up on the work each visit
                depends on.
              </p>
            </div>
          </Reveal>
        </section>
        <section className="v3-portals" id="portals" aria-labelledby="portals-heading">
          <Reveal className="v3-wrap v3-portals-inner">
            <div>
              <p className="v3-eyebrow">
                <i /> Access the platform
              </p>
              <h2 id="portals-heading">Five connected workspaces.</h2>
              <p>
                Choose the portal that matches your role. Access depends on your account and
                permissions.
              </p>
              <ConnectionPaths />
            </div>
            <ol>
              {PORTALS.map(({ path, phase }, index) => (
                <li key={path}>
                  <Link href={path}>
                    <span className="v3-portal-phase">Phase {phase}</span>
                    <span>
                      <strong>{portalDetails[index]?.[0]}</strong>
                      <small>{portalDetails[index]?.[1]}</small>
                    </span>
                    <WorkspaceIcon name="arrow" />
                  </Link>
                </li>
              ))}
            </ol>
          </Reveal>
        </section>
        <section className="v3-journey" id="journey" aria-labelledby="journey-heading">
          <Reveal className="v3-wrap">
            <p className="v3-eyebrow">
              <i /> The nursing journey
            </p>
            <h2 id="journey-heading">From application to payout.</h2>
            <ol>
              {journey.map(([title, detail], index) => (
                <li key={title}>
                  <span aria-hidden="true">
                    <WorkspaceIcon name={capabilities[index]![0]} />
                  </span>
                  <h3>{title}</h3>
                  <p>{detail}</p>
                </li>
              ))}
            </ol>
          </Reveal>
        </section>
        <section className="v3-boundaries" aria-labelledby="boundaries-heading">
          <Reveal className="v3-wrap v3-overview-inner">
            <div>
              <p className="v3-eyebrow">
                <i /> Responsible operations
              </p>
              <h2 id="boundaries-heading">Access follows the role.</h2>
            </div>
            <p>
              Access is scoped to the person’s role and records. CareBridge records operational
              activity and approvals. Clinical records stay in the clinical record system. Real
              patient data remains subject to the go-live gate.
            </p>
          </Reveal>
        </section>
        <section className="v3-closing" data-ambient="paused" aria-labelledby="closing-heading">
          <ArchitecturalGrid />
          <ConnectionPaths />
          <Reveal className="v3-wrap">
            <p className="v3-eyebrow">
              <i /> Nursing professionals
            </p>
            <h2 id="closing-heading">Start your CareBridge application.</h2>
            <PrimaryLink href="/nurse/sign-up" light>
              Apply as a nurse
            </PrimaryLink>
          </Reveal>
        </section>
      </main>
      <footer className="v3-footer">
        <div className="v3-wrap">
          <div className="v3-footer-main">
            <div>
              <Wordmark />
              <p>Home nursing operations</p>
            </div>
            <nav aria-label="Footer platform">
              <a href="#platform">Platform</a>
              <a href="#workflow">Product preview</a>
              <a href="#journey">How it works</a>
            </nav>
            <nav aria-label="Footer portals">
              {PORTALS.map(({ path }, index) => (
                <Link key={path} href={path + '/sign-in'}>
                  {portalDetails[index]?.[0]}
                </Link>
              ))}
            </nav>
          </div>
          <div className="v3-footer-end">
            <p>
              <BrandSymbol /> © {new Date().getFullYear()} CareBridge
            </p>
            <MotionPreference />
          </div>
        </div>
      </footer>
    </div>
  );
}
