// The graph page shows each team's schema as GraphQL, exactly as the team published it.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ signedIn: true, graph: undefined as unknown }));
vi.mock('../src/server', () => ({
  whoami: async () => (state.signedIn ? { name: 'Sam' } : undefined),
  registry: async () => ({ ok: true, status: 200, data: state.graph }),
}));
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`); } }));

import Graph from '../app/graph/page';

const vehicles = 'type Vehicle @key(fields: "id") {\n  id: ID!\n  name: String!\n}\n\ntype Query {\n  vehicle(id: ID!): Vehicle\n}';
const upkeep = 'enum Urgency {\n  low\n  high\n}\n\ntype Vehicle @key(fields: "id") {\n  id: ID!\n  name: String! @external\n}';

beforeEach(() => {
  state.signedIn = true;
  state.graph = { subgraphs: [{ name: 'vehicles', version: 4, url: 'http://vehicles:5500/graphql', sdl: vehicles }, { name: 'upkeep', version: 6, url: 'http://upkeep:5600/graphql', sdl: upkeep }], publicSdl: 'type Query {\n  vehicle(id: ID!): Vehicle\n}', errors: [] };
});

const render = async () => renderToStaticMarkup(await Graph());
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

describe('the graph page', () => {
  it('shows each subgraph with its version, address and whole schema as GraphQL', async () => {
    const html = await render();
    for (const [name, version, url, sdl] of [['vehicles', 4, 'http://vehicles:5500/graphql', vehicles], ['upkeep', 6, 'http://upkeep:5600/graphql', upkeep]] as const) {
      const section = html.slice(html.indexOf(`id="${name}"`));
      expect(section).toContain(`v${version}`);
      expect(section).toContain(url);
      expect(text(section.slice(0, section.indexOf('</section>')))).toContain(sdl);
    }
  });

  it('keeps enums and every field, which the old card list left out, and does not say a shared type has one owner', async () => {
    const html = await render();
    expect(text(html)).toContain('enum Urgency');
    expect(text(html)).toContain('name: String! @external');
    expect(html).not.toContain('owned by');
  });

  it('shows what apps can ask, apart from the teams', async () => {
    const html = await render();
    expect(html).toContain('id="public"');
    expect(text(html.slice(html.indexOf('id="public"')))).toContain('vehicle(id: ID!): Vehicle');
  });

  it('puts the schema on the page as text, never as markup', async () => {
    state.graph = { subgraphs: [{ name: 'vehicles', version: 1, url: 'http://v', sdl: 'type Query { a: String } # <script>alert(1)</script>' }], publicSdl: '', errors: [] };
    const html = await render();
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('says when the graph does not compose', async () => {
    state.graph = { subgraphs: [], publicSdl: '', errors: ['Field x is defined twice.'] };
    expect(await render()).toContain('Field x is defined twice.');
  });

  it('sends a person who is not signed in to the sign-in page', async () => {
    state.signedIn = false;
    await expect(Graph()).rejects.toThrow('redirect:/sign-in');
  });
});
