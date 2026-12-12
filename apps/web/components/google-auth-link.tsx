import Image from 'next/image';
import { googleConfig, type googlePortals } from '@/server/google-auth';

export function GoogleAuthLink({
  portal,
  signup = false,
}: {
  portal: keyof typeof googlePortals;
  signup?: boolean;
}) {
  if (!googleConfig()) return null;
  const href = '/api/auth/google/start?portal=' + portal + (signup ? '&mode=signup' : '');
  return (
    <a className="btn mt-4 w-full justify-center gap-3.5" href={href}>
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-white">
        <Image src="/brand/google-g.png" width={14} height={14} alt="" className="object-contain" />
      </span>
      <span>{signup ? 'Create account with Google' : 'Sign in with Google'}</span>
    </a>
  );
}
