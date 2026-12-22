// What `garage publish` does with a team's repo: the schema to the subgraph registry, the module files to the
// screen service, and every screen released there, live. The same steps on a developer's computer and in CI.

export type Call = (method: string, path: string, body: unknown, base: string) => Promise<{ ok: boolean; status: number; json: Record<string, unknown> }>;

export interface PublishInput {
  call: Call;
  /** The subgraph registry, and the screen service of the environment being released to. */
  graphUrl: string;
  screensUrl: string;
  graph?: { name: string; sdl: string; url: string } | undefined;
  modules: readonly { file: string; body: { id: string } }[];
  screens: readonly { file: string; body: unknown }[];
  /** Where this release came from: repository, commit and pull request. */
  provenance?: unknown;
}

const reason = (json: Record<string, unknown>) => `${String(json.message ?? 'refused')}${((json.problems as string[] | undefined) ?? []).map((p) => `\n  - ${p}`).join('')}`;

export async function publishAll(input: PublishInput): Promise<{ lines: string[]; errors: string[]; failed: boolean }> {
  const lines: string[] = [];
  const errors: string[] = [];
  const stop = (error: string) => ({ lines, errors: [...errors, error], failed: true });

  if (input.graph) {
    const r = await input.call('PUT', `/graph/${input.graph.name}`, { sdl: input.graph.sdl, url: input.graph.url }, input.graphUrl);
    if (!r.ok) return stop(`✗ schema: ${reason(r.json)}`);
    lines.push(`✓ schema "${input.graph.name}" published (version ${String(r.json.version)})`);
  }
  for (const m of input.modules) {
    const r = await input.call('PUT', `/modules/${m.body.id}`, { module: m.body }, input.screensUrl);
    if (!r.ok) return stop(`✗ ${m.file}: ${reason(r.json)}`);
    lines.push(`✓ module ${m.body.id} published`);
  }
  // Each screen on its own: one that needs a field another team has not published yet must not hold the rest back.
  for (const s of input.screens) {
    const r = await input.call('POST', '/releases', { file: s.body, ...(input.provenance !== undefined && { provenance: input.provenance }) }, input.screensUrl);
    if (!r.ok) errors.push(`✗ ${s.file}: ${reason(r.json)}`);
    else lines.push(r.json.result === 'same' ? `· ${s.file}: unchanged (version ${String(r.json.version)})` : `✓ ${s.file}: live as version ${String(r.json.version)}`);
  }
  return { lines, errors, failed: errors.length > 0 };
}
