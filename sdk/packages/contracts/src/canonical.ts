/** `<namespace>.<Name>.v<major>`, such as `core.Card.v1` or `vehicles.VinCard.v1`. */
export type ComponentId = `${string}.${string}.v${number}`;

const FORM = /^(?:([a-z][a-z0-9-]*)\.)?([A-Z][A-Za-z0-9]*)(?:\.v([1-9][0-9]*))?$/;

/**
 * The full id for a type as a screen file writes it: `Card` is `core.Card.v1`, `Card.v2` is `core.Card.v2`,
 * `vehicles.VinCard` is `vehicles.VinCard.v1`.
 */
export function canonicalType(type: string): ComponentId {
  const m = FORM.exec(type);
  if (!m) throw new RangeError(`"${type}" is not a component type such as Card, vehicles.VinCard or Card.v2`);
  return `${m[1] ?? 'core'}.${m[2]}.v${m[3] ?? '1'}` as ComponentId;
}

/** The form a screen file uses: no `core.` and no `.v1`. The inverse of `canonicalType`. */
export function shortType(id: ComponentId): string {
  const [ns, name, v] = parts(id);
  return `${ns === 'core' ? '' : `${ns}.`}${name}${v === 1 ? '' : `.v${v}`}`;
}

export function parts(id: string): [namespace: string, name: string, major: number] {
  const m = /^([a-z][a-z0-9-]*)\.([A-Z][A-Za-z0-9]*)\.v([1-9][0-9]*)$/.exec(id);
  if (!m) throw new RangeError(`"${id}" is not a component id such as vehicles.VinCard.v1`);
  return [m[1]!, m[2]!, Number(m[3])];
}

export const isComponentId = (id: unknown): id is ComponentId => typeof id === 'string' && /^([a-z][a-z0-9-]*)\.([A-Z][A-Za-z0-9]*)\.v([1-9][0-9]*)$/.test(id);

/** `vehicles.VinCard.v1` becomes `vehicles.VinCard.v2`. */
export const nextId = (id: ComponentId): ComponentId => {
  const [ns, name, v] = parts(id);
  return `${ns}.${name}.v${v + 1}` as ComponentId;
};

/** The short form of any spelling, or the text itself when it is not a component type at all. */
export function normType(type: string): string {
  try {
    return shortType(canonicalType(type));
  } catch {
    return type;
  }
}
