import { registryKey, ScreenFile } from '@garage/screen-schema';
import { ownOrigin } from '../../../src/origin';
import { openPullRequest, pathFor, type PullRequestWays } from '../../../src/pull-request';
import { registry, whoami } from '../../../src/server';

/** The ways this Studio can open a pull request: a GitHub token, or a folder of clones on this computer. */
const ways = (): PullRequestWays => (process.env.STUDIO_GITHUB_TOKEN ? { github: { token: process.env.STUDIO_GITHUB_TOKEN } } : process.env.STUDIO_REPOS_DIR ? { local: { reposDir: process.env.STUDIO_REPOS_DIR } } : {});

/**
 * Saving a screen in the Studio opens a pull request on the repository that owns it. Nothing is written to a
 * registry: a merge releases the file, so the repository stays the only source of truth.
 */
export async function POST(request: Request) {
  if (!ownOrigin(request)) return Response.json({ message: 'Wrong origin.' }, { status: 403 });
  const who = await whoami();
  if (!who?.permissions.includes('studio:publish')) return Response.json({ message: 'You can look at screens, but changing one needs the permission to publish.' }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { file?: unknown; note?: string };
  const file = ScreenFile.safeParse(body.file);
  if (!file.success) return Response.json({ message: 'The screen is not valid.', problems: file.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`) }, { status: 422 });
  const key = registryKey(file.data);
  const moduleId = file.data.id.split('.')[0]!;
  if (who.ns !== '*' && !who.ns.split(',').includes(moduleId)) return Response.json({ message: `You may change "${who.ns || 'no module'}" screens only.` }, { status: 403 });
  const modules = await registry<{ id: string; repo?: string; screensDir?: string }[]>('/modules');
  const module = Array.isArray(modules.data) ? modules.data.find((m) => m.id === moduleId) : undefined;
  if (!module?.repo) return Response.json({ message: `The ${moduleId} module does not say which repository its screens are in. Publish its module file again (it needs "repo").` }, { status: 422 });
  try {
    const path = pathFor({ id: moduleId, screensDir: module.screensDir ?? 'screens' }, key);
    const out = await openPullRequest({ repo: module.repo, path, content: `${JSON.stringify(file.data, null, 2)}\n`, title: `Change ${key}`, body: String(body.note ?? ''), author: who.name, key }, ways());
    return Response.json(out);
  } catch (error) {
    return Response.json({ message: error instanceof Error ? error.message : 'The pull request could not be opened.' }, { status: 422 });
  }
}
