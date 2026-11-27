import Link from 'next/link';
import { PORTALS } from './portals';

export default function HomePage() {
  return (
    <main>
      <h1>CareBridge Operations Platform</h1>
      <ul>
        {PORTALS.map((portal) => (
          <li key={portal.path}>
            <Link href={portal.path}>{portal.name}</Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
