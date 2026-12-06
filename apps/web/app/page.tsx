import Link from 'next/link';
import { CareBridgeMark, CarePhoto } from '@/components/care-front';
import { ApplyLink } from '@/components/uiverse-actions';
import { WorkflowPreview } from '@/components/workflow-preview';
import { PORTALS } from './portals';

const PORTAL_DETAILS = [
  'Credentials, shifts and payments',
  'Scheduling and care coordination',
  'Oversight, approvals and payouts',
  'Patient and family access',
  'Referral partner access',
];

export default function HomePage() {
  return (
    <div className="care-home">
      <header className="care-nav">
        <CareBridgeMark />
        <nav className="care-nav-actions" aria-label="Main navigation">
          <a className="care-nav-directory" href="#workflow">
            Explore
          </a>
          <a className="care-nav-directory" href="#portals">
            Portals
          </a>
          <Link className="care-header-signin" href="/nurse/sign-in">
            Sign in
          </Link>
        </nav>
      </header>
      <main id="main">
        <section className="care-hero" aria-labelledby="hero-heading">
          <div className="care-hero-copy">
            <p className="care-kicker">Home nursing operations</p>
            <h1 id="hero-heading">
              Good care starts <em>closer to home.</em>
            </h1>
            <p className="care-intro">
              Apply to join the CareBridge nursing team and manage your credentials, shifts and
              payments in one place.
            </p>
            <div className="care-hero-actions">
              <ApplyLink>Sign up as a nurse</ApplyLink>
              <Link className="care-text-link" href="/nurse/sign-in">
                Nurse sign-in
              </Link>
            </div>
          </div>
          <div className="care-hero-visual">
            <CarePhoto className="care-hero-photo" priority />
            <a className="care-hero-preview-link" href="#workflow">
              <span aria-hidden="true">&darr;</span> See the nurse portal
            </a>
          </div>
        </section>
        <section id="workflow" className="care-workflow" aria-labelledby="workflow-heading">
          <div className="care-width">
            <h2 id="workflow-heading">
              From your first application
              <br className="care-wide-break" /> to your next shift.
            </h2>
            <WorkflowPreview />
          </div>
        </section>
        <section
          id="portals"
          className="care-width care-directory"
          aria-labelledby="portals-heading"
        >
          <h2 id="portals-heading">Find your portal</h2>
          <ul>
            {PORTALS.map((portal, index) => (
              <li key={portal.path}>
                <Link href={portal.path}>
                  <span>
                    <strong>{portal.name}</strong>
                    <span>{PORTAL_DETAILS[index]}</span>
                  </span>
                  <span aria-hidden="true" className="care-directory-arrow">
                    ↗
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className="care-footer">
        <CareBridgeMark />
      </footer>
    </div>
  );
}
