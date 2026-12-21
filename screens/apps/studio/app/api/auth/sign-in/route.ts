import { cookies } from 'next/headers';
import { COOKIE, identityUrl } from '../../../../src/server';
import { ownOrigin } from '../../../../src/origin';

export async function POST(request: Request) {
  if (!ownOrigin(request)) return new Response('Wrong origin', { status: 403 });
  const form = await request.formData();
  const r = await fetch(`${identityUrl()}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person: String(form.get('person') ?? '') }) });
  if (!r.ok) return new Response(null, { status: 303, headers: { location: '/sign-in' } });
  (await cookies()).set(COOKIE, ((await r.json()) as { token: string }).token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 3600 });
  return new Response(null, { status: 303, headers: { location: '/' } });
}
