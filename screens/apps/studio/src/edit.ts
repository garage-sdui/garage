import { components, type CoreType, type ScreenFile, type ScreenElement } from '@garage/screen-schema';
import { z } from 'zod';

type File = ScreenFile;
const clone = <T,>(v: T): T => structuredClone(v);

export interface Row { id: string; depth: number; type: string }

/** The layout as a list, in the order it is drawn. */
export function outline(file: File): Row[] {
  const rows: Row[] = [];
  const walk = (id: string, depth: number) => {
    const el = file.layout.elements[id];
    if (!el || rows.length > 400) return;
    rows.push({ id, depth, type: el.type });
    for (const child of el.children ?? []) walk(child, depth + 1);
  };
  walk(file.layout.root, 0);
  return rows;
}

const parentOf = (file: File, id: string) => Object.entries(file.layout.elements).find(([, el]) => el.children?.includes(id))?.[0];

const freshId = (file: File, type: string) => {
  const base = type.charAt(0).toLowerCase() + type.slice(1);
  for (let n = 1; ; n += 1) if (!file.layout.elements[`${base}${n}`]) return `${base}${n}`;
};

/** Adds a component, with its example props, last inside `into` (or the root when that cannot hold children). */
export function addElement(file: File, type: CoreType, into?: string): { file: File; id: string } {
  const next = clone(file);
  const id = freshId(next, type);
  const def = components[type];
  next.layout.elements[id] = { type, props: clone(def.example) } as ScreenElement;
  let parent = into && next.layout.elements[into] && (components[next.layout.elements[into]!.type as CoreType] as { container?: boolean } | undefined)?.container ? into : next.layout.root;
  if (!(components[next.layout.elements[parent]!.type as CoreType] as { container?: boolean } | undefined)?.container) parent = next.layout.root;
  const holder = next.layout.elements[parent]!;
  holder.children = [...(holder.children ?? []), id];
  return { file: next, id };
}

export function moveElement(file: File, id: string, direction: -1 | 1): File {
  const next = clone(file);
  const parent = parentOf(next, id);
  if (!parent) return file;
  const list = next.layout.elements[parent]!.children!;
  const i = list.indexOf(id);
  const j = i + direction;
  if (j < 0 || j >= list.length) return file;
  [list[i], list[j]] = [list[j]!, list[i]!];
  return next;
}

export function removeElement(file: File, id: string): File {
  if (id === file.layout.root) return file;
  const next = clone(file);
  const drop = (x: string) => {
    for (const child of next.layout.elements[x]?.children ?? []) drop(child);
    delete next.layout.elements[x];
  };
  const parent = parentOf(next, id);
  if (parent) next.layout.elements[parent]!.children = next.layout.elements[parent]!.children!.filter((c) => c !== id);
  drop(id);
  return next;
}

export function setProp(file: File, id: string, name: string, value: unknown): File {
  const next = clone(file);
  const el = next.layout.elements[id];
  if (!el) return file;
  if (value === undefined || value === '') delete el.props[name];
  else el.props[name] = value;
  return next;
}

export interface PropField { name: string; about: string; kind: 'choice' | 'text' | 'number' | 'boolean' | 'json'; options: string[]; optional: boolean }

interface J { type?: string; enum?: string[]; anyOf?: J[]; properties?: Record<string, J & { description?: string }>; required?: string[]; description?: string }

/** The fields of a component's props form, read from its Zod schema so it always matches the contract. */
export function propFields(type: string): PropField[] {
  if (!Object.hasOwn(components, type)) return [];
  const schema = z.toJSONSchema(components[type as CoreType].props, { io: 'input', unrepresentable: 'any' }) as J;
  return Object.entries(schema.properties ?? {}).map(([name, prop]) => {
    const forms = prop.anyOf ?? [prop];
    const options = forms.find((f) => f.enum)?.enum ?? [];
    const has = (...types: string[]) => forms.some((f) => f.type && types.includes(f.type));
    const kind: PropField['kind'] = options.length ? 'choice' : has('string') ? 'text' : has('number', 'integer') ? 'number' : has('boolean') ? 'boolean' : 'json';
    return { name, about: prop.description ?? '', kind, options, optional: !schema.required?.includes(name) };
  });
}
