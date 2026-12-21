import { cookies } from 'next/headers';
import { COOKIE, identity } from '../../../../src/gateway';
import { ownOrigin, safeNext } from '../../../../src/origin';

export async function POST(request: Request) {
  // A form from another site must not sign anyone in.
  if (!ownOrigin(request)) return new Response('Wrong origin', { status: 403 });
  const form = await request.formData();
  const response = await fetch(`${identity()}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person: String(form.get('person') ?? '') }) });
  if (!response.ok) return new Response(null, { status: 303, headers: { location: '/sign-in' } });
  const { token } = (await response.json()) as { token: string };
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 3600 });
  return new Response(null, { status: 303, headers: { location: safeNext(form.get('next'), '/') } });
}
