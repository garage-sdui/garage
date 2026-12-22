// A native page's queries are in the web app's code, not in a published screen, so the check made when a team
// publishes its schema does not know them. This looks at every one, in each web/app/**/queries.ts, against the graph
// as it is now. Needs the stack running.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSchema, parse, validate } from 'graphql';

const web = fileURLToPath(new URL('../../web/', import.meta.url));
const files = readdirSync(join(web, 'app'), { recursive: true }).map(String).filter((f) => /(^|[\\/])queries\.ts$/.test(f)).map((f) => join(web, 'app', f));
/** `export const NAME = 'query …';` on one line. */
const queriesIn = (text) => [...text.matchAll(/^export const (\w+) = '((?:query|mutation)\b.*)';$/gm)].map(([, name, query]) => ({ name, query }));

describe('the queries of native pages', async () => {
  const schema = buildSchema(await (await fetch('http://127.0.0.1:5405/public.graphql')).text());

  it('are found', () => assert.ok(files.flatMap((f) => queriesIn(readFileSync(f, 'utf8'))).length >= 5));

  for (const file of files) {
    for (const { name, query } of queriesIn(readFileSync(file, 'utf8'))) {
      it(`${relative(web, file).replaceAll('\\', '/')} ${name} fits the graph`, () => assert.deepEqual(validate(schema, parse(query)).map((e) => e.message), []));
    }
  }

  it('would be refused if a team took a field away', () => {
    assert.match(validate(schema, parse('{ vehicles(first: 1) { rows { fuelSummary { gone } } } }'))[0].message, /gone/);
  });
});
