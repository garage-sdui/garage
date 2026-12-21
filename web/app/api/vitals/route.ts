import { ownOrigin } from '../../../src/origin';

/** Page speed from real visits, with the screen and its version, so a slow publish shows up. */
export async function POST(request: Request) {
  if (!ownOrigin(request)) return new Response(null, { status: 403 });
  const text = await request.text();
  if (text.length > 2000) return new Response(null, { status: 413 });
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    console.log(JSON.stringify({ level: 'info', service: 'web', message: 'web vital', name: v.name, value: v.value, screen: v.screen, version: v.version }));
  } catch { /* not a report */ }
  return new Response(null, { status: 204 });
}
