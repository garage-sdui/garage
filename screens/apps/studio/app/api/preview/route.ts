import { identityUrl, registry } from '../../../src/server';
import { ownOrigin } from '../../../src/origin';

/** Fills an unsaved screen with real data, as a chosen person would get it. Nothing is saved. */
export async function POST(request: Request) {
  if (!ownOrigin(request)) return Response.json({ message: 'Wrong origin.' }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { file?: unknown; person?: string; params?: Record<string, string>; rendererVersion?: string; app?: string };
  const t = await fetch(`${identityUrl()}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person: body.person }) });
  if (!t.ok) return Response.json({ message: 'Choose a person to preview as.' }, { status: 422 });
  const { token } = (await t.json()) as { token: string };
  const out = await registry('/preview', { method: 'POST', body: { file: body.file, asToken: token, params: body.params, rendererVersion: body.rendererVersion, app: body.app } });
  return Response.json(out.data, { status: out.status });
}
