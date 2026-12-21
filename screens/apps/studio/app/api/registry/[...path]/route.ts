import { registry } from '../../../../src/server';
import { ownOrigin } from '../../../../src/origin';

/** The editor's calls to the registry. The token stays here; other sites are refused. */
async function pass(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  // A page's own reads carry no Origin header, and another site cannot read the answer. Anything that changes something must come from this site.
  if (request.method !== 'GET' && !ownOrigin(request)) return Response.json({ message: 'Wrong origin.' }, { status: 403 });
  const path = `/${(await params).path.map(encodeURIComponent).join('/')}${new URL(request.url).search}`;
  const hasBody = request.method !== 'GET' && request.method !== 'DELETE';
  if (hasBody && !request.headers.get('content-type')?.includes('application/json')) return Response.json({ message: 'JSON only.' }, { status: 415 });
  const out = await registry(path, { method: request.method, ...(hasBody && { body: await request.json().catch(() => ({})) }) });
  return Response.json(out.data, { status: out.status });
}
export { pass as GET, pass as POST, pass as PUT, pass as DELETE };
