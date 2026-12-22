import { isComponentId, parts } from './canonical.js';
import type { Contract } from './check.js';

const pascal = (ns: string) => ns.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
const key = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));

/** A TypeScript type for a JSON Schema property, kept simple: anything it cannot say plainly is `unknown`. */
function typeOf(schema: unknown): string {
  if (typeof schema !== 'object' || schema === null) return 'unknown';
  const s = schema as { type?: unknown; enum?: unknown; items?: unknown };
  if (Array.isArray(s.enum) && s.enum.length > 0 && s.enum.every((v) => ['string', 'number', 'boolean'].includes(typeof v))) return s.enum.map((v) => (typeof v === 'string' ? `'${v.replace(/'/g, "\\'")}'` : String(v))).join(' | ');
  if (s.type === 'string') return 'string';
  if (s.type === 'number' || s.type === 'integer') return 'number';
  if (s.type === 'boolean') return 'boolean';
  if (s.type === 'array') {
    const item = typeOf(s.items);
    return item.includes(' ') ? `(${item})[]` : `${item}[]`;
  }
  if (s.type === 'object') return 'Record<string, unknown>';
  return 'unknown';
}

/** TypeScript source with one props interface for each component a team owns. Core components need none. */
export function generateTypes(all: readonly Contract[]): string {
  const out = ['// Generated from the contracts in platform-sdk/contracts. Do not edit.', ''];
  for (const c of all) {
    if (!isComponentId(c.id)) continue;
    const [ns, name, major] = parts(c.id);
    if (ns === 'core') continue;
    const required = new Set(c.props.required ?? []);
    out.push(`/** ${c.description.replace(/\*\//g, '* /')} */`, `export interface ${pascal(ns)}${name}V${major}Props {`);
    for (const [prop, schema] of Object.entries(c.props.properties ?? {})) out.push(`  ${key(prop)}${required.has(prop) ? '' : '?'}: ${typeOf(schema)};`);
    out.push('}', '');
  }
  return out.join('\n');
}
