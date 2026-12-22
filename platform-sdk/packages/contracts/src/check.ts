import { canonicalType, isComponentId, nextId, type ComponentId } from './canonical.js';

export interface JsonSchemaObject {
  type: 'object';
  properties?: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
  [key: string]: unknown;
}

/** One version of one component: what a screen may pass it, and what an app that lacks it draws instead. */
export interface Contract {
  id: ComponentId;
  description: string;
  /** The first renderer version that draws it. Core components only need this, for apps that send no list. */
  since?: string;
  container?: true;
  props: JsonSchemaObject;
  /** Props added after the component, with the renderer version that understands each. */
  propsSince?: Record<string, string>;
  example: Record<string, unknown>;
  /** What an app without this component draws. Required for every component that is not core. */
  fallback?: { type: string; props: Record<string, unknown> };
}

const isCore = (id: string) => id.startsWith('core.');
const required = (c: Contract) => c.props.required ?? [];
const propNames = (c: Contract) => Object.keys(c.props.properties ?? {});

/**
 * Checks a set of contracts: ids, fallbacks, examples, and, given the set released before, that nothing
 * changed in a way that breaks a screen already written. Returns messages; empty means fine.
 */
export function checkContracts(all: readonly Contract[], previous: readonly Contract[] = []): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const coreIds = new Set(all.filter((c) => isComponentId(c.id) && isCore(c.id)).map((c) => c.id));

  for (const c of all) {
    if (!isComponentId(c.id)) {
      problems.push(`${String(c.id)}: not a valid component id such as vehicles.VinCard.v1`);
      continue;
    }
    if (seen.has(c.id)) problems.push(`${c.id}: appears twice`);
    seen.add(c.id);
    if (typeof c.description !== 'string' || c.description.length === 0) problems.push(`${c.id}: description is required`);
    if (c.props?.type !== 'object') problems.push(`${c.id}: props must be a JSON Schema object`);
    else if (!isCore(c.id) && c.props.additionalProperties !== false) problems.push(`${c.id}: props must set additionalProperties to false`);
    for (const key of required(c)) if (!(key in (c.example ?? {}))) problems.push(`${c.id}: example is missing required prop "${key}"`);

    if (isCore(c.id)) continue;
    if (!c.fallback) {
      problems.push(`${c.id}: fallback is required`);
      continue;
    }
    let fb: ComponentId | undefined;
    try {
      fb = canonicalType(c.fallback.type);
    } catch {
      problems.push(`${c.id}: fallback type "${c.fallback.type}" is not a component type`);
    }
    if (fb && !isCore(fb)) problems.push(`${c.id}: fallback must be core only; "${c.fallback.type}" is not core`);
    else if (fb && !coreIds.has(fb)) problems.push(`${c.id}: fallback "${c.fallback.type}" is not a core component this set knows`);
  }

  const now = new Map(all.map((c) => [c.id, c] as const));
  for (const before of previous) {
    const after = now.get(before.id);
    if (!after) {
      problems.push(`${before.id}: was removed; keep it until no supported build lacks its replacement`);
      continue;
    }
    for (const prop of propNames(before)) if (!propNames(after).includes(prop)) problems.push(`${before.id}: prop "${prop}" was removed; make ${nextId(before.id)}`);
    for (const prop of required(after)) if (!required(before).includes(prop)) problems.push(`${before.id}: prop "${prop}" is required now; make it optional or make ${nextId(before.id)}`);
  }
  return problems;
}

