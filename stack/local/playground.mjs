#!/usr/bin/env node
// A page for reading the schema and trying queries (GraphiQL), for this computer only. It works with the stack
// started by Docker or without it:   node local/playground.mjs   then open http://127.0.0.1:5460
//
// The product keeps introspection off. This page answers the schema questions itself, from the public schema the
// subgraph registry serves, and sends every other query to the gateway as the demo person chosen on the page.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSchema, graphql, parse, print } from 'graphql';

const modules = join(dirname(fileURLToPath(import.meta.url)), 'node_modules');
const ASSETS = {
  '/assets/graphiql.css': ['graphiql/graphiql.min.css', 'text/css'],
  '/assets/react.js': ['react/umd/react.production.min.js', 'text/javascript'],
  '/assets/react-dom.js': ['react-dom/umd/react-dom.production.min.js', 'text/javascript'],
  '/assets/graphiql.js': ['graphiql/graphiql.min.js', 'text/javascript'],
};

const ROOT_TYPES = ['Query', 'Mutation', 'Subscription'];
const KINDS = { ObjectTypeDefinition: 'type', ObjectTypeExtension: 'type', InterfaceTypeDefinition: 'interface', InterfaceTypeExtension: 'interface', InputObjectTypeDefinition: 'input', InputObjectTypeExtension: 'input', EnumTypeDefinition: 'enum', EnumTypeExtension: 'enum' };

/**
 * What each subgraph exposes, from the schemas the registry holds: the entry points it adds to Query and Mutation, and
 * the types it writes. A type that more than one subgraph writes names the others, and a field a subgraph takes from
 * another one (@external) is marked, so it is clear which team adds what.
 */
export function describeSubgraphs(subgraphs) {
  const parsed = subgraphs.map((s) => ({ ...s, definitions: parse(s.sdl).definitions.filter((d) => KINDS[d.kind]) }));
  const writtenBy = (type) => parsed.filter((s) => s.definitions.some((d) => d.name.value === type)).map((s) => s.name);
  const text = (node) => node.description?.value;
  const field = (node) => {
    if (node.kind === 'EnumValueDefinition') return { name: node.name.value, signature: node.name.value, description: text(node), external: false };
    const args = node.arguments?.length ? `(${node.arguments.map((a) => `${a.name.value}: ${print(a.type)}`).join(', ')})` : '';
    return { name: node.name.value, signature: `${node.name.value}${args}: ${print(node.type)}`, description: text(node), external: Boolean(node.directives?.some((d) => d.name.value === 'external')) };
  };
  return parsed.map((s) => {
    const merged = new Map();
    for (const d of s.definitions) {
      const name = d.name.value;
      const keys = d.directives.filter((x) => x.name.value === 'key').map((x) => x.arguments.find((a) => a.name.value === 'fields')?.value.value).filter(Boolean);
      const held = merged.get(name) ?? { name, kind: KINDS[d.kind], description: undefined, keys: [], fields: [] };
      held.description ??= text(d);
      held.keys.push(...keys);
      held.fields.push(...(d.fields ?? d.values ?? []).map(field));
      merged.set(name, held);
    }
    const all = [...merged.values()];
    return {
      name: s.name,
      version: s.version,
      url: s.url,
      roots: all.filter((t) => ROOT_TYPES.includes(t.name)).map((t) => ({ kind: t.name, fields: t.fields })),
      types: all.filter((t) => !ROOT_TYPES.includes(t.name)).map((t) => ({ ...t, also: writtenBy(t.name).filter((n) => n !== s.name) })),
    };
  });
}

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Garage GraphQL playground</title>
<link rel="stylesheet" href="/assets/graphiql.css">
<style>html,body{height:100%;margin:0}body{display:flex;flex-direction:column;font-family:system-ui,sans-serif}header{display:flex;gap:12px;align-items:center;padding:8px 14px;border-bottom:1px solid #d9dce3}select,button{font:inherit;padding:4px 8px}main{flex:1;min-height:0;display:flex}#graphiql{flex:1;min-width:0}
#subgraphs{width:380px;flex:none;overflow:auto;padding:10px 14px;border-right:1px solid #d9dce3;font-size:13px;line-height:1.45}#subgraphs[hidden]{display:none}
#subgraphs details{margin:6px 0}#subgraphs summary{cursor:pointer}#subgraphs ul{list-style:none;margin:4px 0 8px;padding-left:14px}#subgraphs code{font-size:12px}
#subgraphs .meta{color:#5b6270;font-size:12px}#subgraphs h4{margin:10px 0 2px;font-size:12px;color:#5b6270}#subgraphs .taken code{color:#8a909c}#subgraphs .tag{margin-left:6px;padding:0 6px;border-radius:8px;background:#eef0f4;color:#3d4350;font-size:11px}</style>
</head>
<body>
<header><strong>Garage GraphQL playground</strong><label>Ask as <select id="person"></select></label><button id="show-subgraphs" type="button" aria-expanded="false" aria-controls="subgraphs">What each subgraph exposes</button></header>
<main><aside id="subgraphs" hidden aria-label="What each subgraph exposes"></aside><div id="graphiql"></div></main>
<script src="/assets/react.js"></script>
<script src="/assets/react-dom.js"></script>
<script src="/assets/graphiql.js"></script>
<script>
const person = document.getElementById('person');
const fetcher = async (params) => (await fetch('/graphql', { method: 'POST', headers: { 'content-type': 'application/json', 'x-garage-person': person.value }, body: JSON.stringify(params) })).json();
const query = [
  '# Ctrl+Enter runs. The Docs button (top left) lists every type and field.',
  'query Vehicles {',
  '  vehicles(first: 5) {',
  '    rows { id name status recalls(first: 2) { title } }',
  '  }',
  '}',
  '',
  '# A page, as an app asks for it: choose "Screen" when you run, and keep the variables below.',
  'query Screen($ctx: ClientContext!) {',
  '  screen(id: "vehicles.detail", params: { id: "v1" }, ctx: $ctx) { title version variant layout }',
  '}',
].join('\\n');
const variables = JSON.stringify({ ctx: { app: 'garage-web', platform: 'web', rendererVersion: '1.1.0', components: ['core.Stack.v1', 'core.Heading.v1'] } }, null, 2);
// What each subgraph exposes. Everything is put on the page as text, never as markup.
const h = (tag, props, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids.filter((k) => k !== undefined && k !== null && k !== false)); return el; };
const tag = (text) => h('span', { className: 'tag', textContent: text });
const entry = (f, taken) => h('li', { className: taken ? 'taken' : '', title: f.description || '' }, h('code', { textContent: f.signature }), taken ? tag('from another subgraph') : null, f.description ? h('div', { className: 'meta', textContent: f.description }) : null);
const count = (s, kind) => (s.roots.find((r) => r.kind === kind) || { fields: [] }).fields.length;
const drawSubgraph = (s) => h('details', {},
  h('summary', {}, h('strong', { textContent: s.name }), tag('version ' + s.version), h('div', { className: 'meta', textContent: s.url }), h('div', { className: 'meta', textContent: count(s, 'Query') + ' reads, ' + count(s, 'Mutation') + ' changes, ' + s.types.length + ' types' })),
  ...s.roots.flatMap((r) => [h('h4', { textContent: r.kind === 'Query' ? 'Reads it adds' : r.kind === 'Mutation' ? 'Changes it adds' : r.kind }), h('ul', {}, ...r.fields.map((f) => entry(f, false)))]),
  s.types.length ? h('h4', { textContent: 'Types it writes' }) : null,
  ...s.types.map((t) => h('details', {},
    h('summary', {}, h('code', { textContent: t.name }), tag(t.kind), t.keys.length ? tag('key ' + t.keys.join(', ')) : null, t.also.length ? tag('also written by ' + t.also.join(', ')) : null),
    t.description ? h('div', { className: 'meta', textContent: t.description }) : null,
    h('ul', {}, ...t.fields.map((f) => entry(f, f.external))))));
const panel = document.getElementById('subgraphs');
const toggle = document.getElementById('show-subgraphs');
let loaded = false;
toggle.addEventListener('click', async () => {
  panel.hidden = !panel.hidden;
  toggle.setAttribute('aria-expanded', String(!panel.hidden));
  if (panel.hidden || loaded) return;
  panel.textContent = 'Loading…';
  try {
    const response = await fetch('/subgraphs');
    const list = await response.json();
    if (!response.ok) throw new Error(list.errors ? list.errors[0].message : 'The list could not be read.');
    panel.replaceChildren(...list.map(drawSubgraph));
    loaded = true;
  } catch (error) {
    panel.replaceChildren(h('p', { textContent: error.message }));
  }
});
fetch('/people').then((r) => r.json()).then((people) => {
  for (const p of people) person.add(new Option(p.name + ' (' + p.role + ')', p.id));
  ReactDOM.createRoot(document.getElementById('graphiql')).render(React.createElement(GraphiQL, { fetcher, query, variables, shouldPersistHeaders: false }));
});
</script>
</body>
</html>`;

export async function startPlayground({ port = 5460, host = '127.0.0.1', gateway = 'http://127.0.0.1:5400/graphql', identity = 'http://127.0.0.1:5430', schema = 'http://127.0.0.1:5405/public.graphql' } = {}) {
  const tokens = new Map();
  const tokenFor = async (person) => {
    const held = tokens.get(person);
    if (held && held.until > Date.now()) return held.token;
    const response = await fetch(`${identity}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person }) });
    if (!response.ok) throw new Error(`No sign-in for "${person}".`);
    const { token } = await response.json();
    tokens.set(person, { token, until: Date.now() + 20 * 60_000 });
    return token;
  };

  const send = (res, status, body, type = 'application/json') => {
    res.statusCode = status;
    res.setHeader('content-type', `${type}; charset=utf-8`);
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const refuse = (res, status, message) => send(res, status, { errors: [{ message }] });

  const handle = async (req, res) => {
    // Only this computer's own names, so a web site whose name was pointed here is not served.
    const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
    if (host !== '127.0.0.1' && host !== 'localhost') return refuse(res, 403, 'Open this as 127.0.0.1.');
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return refuse(res, 403, 'Only this page may ask.');
    if (req.method === 'GET' && req.url === '/') return send(res, 200, PAGE, 'text/html');
    if (req.method === 'GET' && ASSETS[req.url]) return send(res, 200, readFileSync(join(modules, ASSETS[req.url][0])), ASSETS[req.url][1]);
    if (req.method === 'GET' && req.url === '/people') return send(res, 200, await (await fetch(`${identity}/people`)).text());
    if (req.method === 'GET' && req.url === '/subgraphs') {
      // Read-only, as the platform person, whose sign-in may read the registry. It never goes to the page.
      const held = await fetch(new URL('/registry/graph', schema), { headers: { authorization: `Bearer ${await tokenFor('sam')}` } });
      if (!held.ok) return refuse(res, 502, `The subgraph registry answered ${held.status}.`);
      return send(res, 200, describeSubgraphs((await held.json()).subgraphs));
    }
    if (req.method !== 'POST' || req.url !== '/graphql') return refuse(res, 404, 'There is nothing here.');
    // A form on another site can post text, but not JSON without asking first.
    if (!String(req.headers['content-type']).startsWith('application/json')) return refuse(res, 415, 'JSON only.');
    let text = '';
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 200_000) return refuse(res, 413, 'Too large.');
    }
    const asked = JSON.parse(text);
    if (/\b__schema\b|\b__type\s*\(/.test(String(asked.query))) {
      const sdl = await (await fetch(schema)).text();
      return send(res, 200, await graphql({ schema: buildSchema(sdl), source: asked.query, variableValues: asked.variables, operationName: asked.operationName }));
    }
    const token = await tokenFor(String(req.headers['x-garage-person'] ?? ''));
    const answer = await fetch(gateway, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: text });
    return send(res, answer.status, await answer.text());
  };

  const server = createServer((req, res) => handle(req, res).catch((error) => refuse(res, 502, `The stack did not answer: ${error.cause?.code ?? error.message}. Is it running?`)));
  await new Promise((resolve) => server.listen(port, host, resolve));
  return {
    port: server.address().port,
    async stop() {
      server.closeAllConnections();
      server.close();
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // In Docker it listens on every address inside its container; the stack publishes the port to this computer only.
  const e = process.env;
  const playground = await startPlayground({ port: Number(e.PLAYGROUND_PORT ?? 5460), ...(e.PLAYGROUND_HOST && { host: e.PLAYGROUND_HOST }), ...(e.GATEWAY_URL && { gateway: e.GATEWAY_URL }), ...(e.IDENTITY_URL && { identity: e.IDENTITY_URL }), ...(e.SCHEMA_URL && { schema: e.SCHEMA_URL }) });
  console.log(`Playground: http://127.0.0.1:${playground.port}  (Ctrl+C stops it)`);
}
