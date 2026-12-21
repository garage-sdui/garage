/**
 * A debug level that shows what services say to each other. It is off unless GARAGE_DEBUG names what to show:
 *
 *   graphql   every GraphQL operation a service sends (the website's server, the screen service's own queries and
 *             actions): the query, the variables, and the answer
 *   http      every call a service makes to a REST service or to the registry: the path, the status, the answer
 *   all       both
 *
 * GARAGE_DEBUG=graphql turns on the graphql calls; GARAGE_DEBUG=all both. A server-rendered page makes its calls on the
 * server, where the browser's network tab cannot see them. This is where they show.
 *
 * It needs only `graphql`, so the Next.js apps can import it (`@garage/subgraph-kit/debug`) without the rest of the kit.
 * A token, password, secret or cookie in a value is hidden. Headers are never printed.
 */
import { parse, print } from 'graphql';

export type DebugKind = 'graphql' | 'http';

const names = () => String(process.env['GARAGE_DEBUG'] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
export const debugOn = (kind: DebugKind): boolean => {
  const on = names();
  return on.includes('all') || on.includes('1') || on.includes('true') || on.includes(kind);
};

const SECRET = /token|password|secret|authorization|cookie/i;
const MAX = () => Math.max(200, Number(process.env['GARAGE_DEBUG_MAX'] ?? 6000) || 6000);
const WIDTH = 100;

/** JSON laid out for reading: an object or a list stays on one line when it fits there, and opens up when it does not. */
const layout = (value: unknown, indent = ''): string => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const list = Array.isArray(value);
  const inner = `${indent}  `;
  const items = Object.entries(value).map(([key, v]) => `${list ? '' : `${JSON.stringify(key)}: `}${layout(v, inner)}`);
  const [open, close] = list ? ['[', ']'] : ['{', '}'];
  if (!items.length) return `${open}${close}`;
  const line = list ? `[${items.join(', ')}]` : `{ ${items.join(', ')} }`;
  if (!line.includes('\n') && indent.length + line.length <= WIDTH) return line;
  return `${open}\n${items.map((item) => inner + item).join(',\n')}\n${indent}${close}`;
};

const format = (value: unknown): string => {
  try {
    // A body that was sent is already text: read it back, so that it is laid out and its secrets are hidden too.
    const data: unknown = typeof value === 'string' && /^\s*[[{]/.test(value) ? JSON.parse(value) : value;
    if (typeof data === 'string') return data;
    return layout(JSON.parse(JSON.stringify(data, (key, v) => (SECRET.test(key) ? '«hidden»' : v)) ?? 'null'));
  } catch {
    return String(value);
  }
};

const formatQuery = (query: string): string => {
  try {
    return print(parse(query));
  } catch {
    return query.trim(); // not valid GraphQL: show it as it was sent
  }
};

/** One named part of a block, every line of it marked so that it can be told from other services' lines. */
const part = (name: string, text: string): string[] => {
  const limit = MAX();
  const cut = text.length > limit ? `${text.slice(0, limit)}\n… (${text.length - limit} more characters; GARAGE_DEBUG_MAX raises the limit)` : text;
  return [`│ ${name}`, ...cut.split('\n').map((line) => `│   ${line}`)];
};

const word = (status: number) => (status >= 500 ? `${status} FAILED` : status >= 400 ? `${status} refused` : String(status));

export interface GraphqlCall {
  /** Who sent it, and where to: 'web → gateway'. */
  route: string;
  query: string;
  variables?: unknown;
  status: number;
  ms: number;
  /** The whole answer: { data, errors }. */
  answer?: unknown;
  traceId?: string | undefined;
}

export function debugGraphql(call: GraphqlCall): void {
  if (!debugOn('graphql')) return;
  const errors = (call.answer as { errors?: { message: string }[] } | undefined)?.errors;
  const lines = [
    `┌ graphql  ${call.route}   ${word(call.status)}   ${call.ms} ms${call.traceId ? `   trace ${call.traceId}` : ''}`,
    ...part('query', formatQuery(call.query)),
    ...part('variables', format(call.variables ?? {})),
    ...(errors?.length ? part('errors', format(errors.map((e) => e.message))) : []),
    ...part('answer', format(call.answer ?? '(no answer)')),
    '└',
  ];
  console.log(lines.join('\n'));
}

export interface HttpCall {
  route: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  request?: unknown;
  answer?: unknown;
  traceId?: string | undefined;
}

export function debugHttp(call: HttpCall): void {
  if (!debugOn('http')) return;
  const lines = [
    `┌ http     ${call.route}   ${call.method} ${call.path}   ${word(call.status)}   ${call.ms} ms${call.traceId ? `   trace ${call.traceId}` : ''}`,
    ...(call.request === undefined ? [] : part('sent', format(call.request))),
    ...part('answer', format(call.answer ?? '(no answer)')),
    '└',
  ];
  console.log(lines.join('\n'));
}
