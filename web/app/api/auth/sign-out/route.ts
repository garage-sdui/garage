import { cookies } from 'next/headers';
import { COOKIE } from '../../../../src/gateway';
import { ownOrigin } from '../../../../src/origin';

export async function POST(request: Request) {
  if (!ownOrigin(request)) return new Response('Wrong origin', { status: 403 });
  (await cookies()).delete(COOKIE);
  return new Response(null, { status: 303, headers: { location: '/sign-in' } });
}
