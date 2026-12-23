import { buildSchema, parse, validate } from 'graphql';
import type { Registry } from '@garage/registry';

/**
 * Which screen versions that can still be shown would stop working on a graph with this schema?
 * The subgraph registry asks before it accepts a schema; the screens are this service's, so it answers.
 */
export async function screensBrokenBy(registry: Registry, publicSdl: string): Promise<string[]> {
  const schema = buildSchema(publicSdl);
  const problems: string[] = [];
  for (const meta of await registry.list()) {
    for (const record of await registry.versions(meta.key)) {
      if (record.status === 'retired' || record.status === 'draft') continue;
      const queries: [string, string | undefined][] = [['query', record.file.query]];
      for (const [name, action] of Object.entries(record.file.actions ?? {})) {
        queries.push([`action ${name}`, action.mutation]);
        if (action.check) queries.push([`action ${name} check`, action.check.query]);
      }
      for (const [name, lookup] of Object.entries(record.file.lookups ?? {})) queries.push([`lookup ${name}`, lookup.query]);
      for (const [where, query] of queries) {
        if (!query) continue;
        try {
          for (const error of validate(schema, parse(query))) problems.push(`${meta.key} version ${record.version}, ${where}: ${error.message}`);
        } catch (error) {
          problems.push(`${meta.key} version ${record.version}: ${error instanceof Error ? error.message : 'does not parse'}`);
        }
      }
    }
  }
  return problems;
}
