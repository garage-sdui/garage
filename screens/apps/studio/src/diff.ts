export interface Line { kind: 'same' | 'add' | 'del'; text: string }

/** A line by line comparison of two texts. */
export function diffLines(a: string, b: string): Line[] {
  const x = a.split('\n');
  const y = b.split('\n');
  const n = x.length;
  const m = y.length;
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) table[i]![j] = x[i] === y[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const out: Line[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { out.push({ kind: 'same', text: x[i]! }); i += 1; j += 1; }
    else if (table[i + 1]![j]! >= table[i]![j + 1]!) { out.push({ kind: 'del', text: x[i]! }); i += 1; }
    else { out.push({ kind: 'add', text: y[j]! }); j += 1; }
  }
  while (i < n) out.push({ kind: 'del', text: x[i++]! });
  while (j < m) out.push({ kind: 'add', text: y[j++]! });
  return out;
}

export interface ElementChange {
  id: string;
  change: 'added' | 'removed' | 'changed';
  type?: string;
  /** What differs on a changed element: `type`, `children`, `visible`, `flag`, `fallback`, or the name of a prop. */
  props?: string[];
}

type El = { type: string; props?: Record<string, unknown>; children?: string[]; visible?: unknown; flag?: string; fallback?: unknown };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Which elements of a layout were added, removed or changed, and what changed in them: by element, not by line. */
export function diffLayouts(a: { elements: Record<string, El> }, b: { elements: Record<string, El> }): ElementChange[] {
  const out: ElementChange[] = [];
  for (const id of [...new Set([...Object.keys(a.elements), ...Object.keys(b.elements)])].sort()) {
    const x = a.elements[id];
    const y = b.elements[id];
    if (!x && y) out.push({ id, change: 'added', type: y.type });
    else if (x && !y) out.push({ id, change: 'removed', type: x.type });
    else if (x && y) {
      const what = [
        ...(x.type === y.type ? [] : ['type']),
        ...[...new Set([...Object.keys(x.props ?? {}), ...Object.keys(y.props ?? {})])].sort().filter((p) => !same(x.props?.[p], y.props?.[p])),
        ...(['children', 'visible', 'flag', 'fallback'] as const).filter((f) => !same(x[f], y[f])),
      ];
      // A change of type, children, visibility or fallback is named before the props, in a fixed order.
      const order = ['type', 'children', 'visible', 'flag', 'fallback'];
      what.sort((p, q) => (order.indexOf(p) < 0 ? 99 : order.indexOf(p)) - (order.indexOf(q) < 0 ? 99 : order.indexOf(q)) || p.localeCompare(q));
      if (what.length > 0) out.push({ id, change: 'changed', type: y.type, props: what });
    }
  }
  return out;
}
