import { NextResponse, type NextRequest } from 'next/server';
import { PREVIEW_COOKIE, previewFrom } from './src/preview';

/**
 * `?preview=pr-123` keeps a preview space for the visit: the screens published to that space are shown instead of
 * the live ones. `?preview=off` leaves it. The address is then reloaded without the parameter, so the page that
 * follows already carries the cookie.
 */
export function proxy(request: NextRequest) {
  const asked = request.nextUrl.searchParams.get('preview');
  if (asked === null) return NextResponse.next();
  const space = previewFrom(asked);
  const url = request.nextUrl.clone();
  url.searchParams.delete('preview');
  const response = NextResponse.redirect(url);
  if (space) response.cookies.set({ name: PREVIEW_COOKIE, value: space, path: '/', sameSite: 'lax', httpOnly: false });
  else response.cookies.delete(PREVIEW_COOKIE);
  return response;
}

export const config = { matcher: ['/((?!_next/|api/|favicon).*)'] };
