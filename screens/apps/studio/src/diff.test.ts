import { describe, expect, it } from 'vitest';
import { diffLayouts } from './diff';

const layout = (elements: Record<string, unknown>) => ({ root: 'page', elements }) as never;

describe('what changed between two layouts', () => {
  const before = layout({ page: { type: 'Stack', props: {}, children: ['head', 'text'] }, head: { type: 'Heading', props: { text: 'Help', subtitle: 'How' } }, text: { type: 'Text', props: { text: 'Old' } } });

  it('says nothing for the same layout', () => {
    expect(diffLayouts(before, JSON.parse(JSON.stringify(before)))).toEqual([]);
  });

  it('diff shows changed props', () => {
    const after = layout({ page: { type: 'Stack', props: {}, children: ['head', 'text'] }, head: { type: 'Heading', props: { text: 'Help, today', subtitle: 'How' } }, text: { type: 'Text', props: { text: 'Old', tone: 'muted' } } });
    expect(diffLayouts(before, after)).toEqual([
      { id: 'head', change: 'changed', type: 'Heading', props: ['text'] },
      { id: 'text', change: 'changed', type: 'Text', props: ['tone'] },
    ]);
  });

  it('lists elements that were added or removed, and a change of type, children, visibility or fallback', () => {
    const after = layout({ page: { type: 'Stack', props: {}, children: ['head', 'extra'], visible: { $state: '/x' } }, head: { type: 'Card', props: { text: 'Help', subtitle: 'How' } }, extra: { type: 'Text', props: { text: 'New' } } });
    expect(diffLayouts(before, after)).toEqual([
      { id: 'extra', change: 'added', type: 'Text' },
      { id: 'head', change: 'changed', type: 'Card', props: ['type'] },
      { id: 'page', change: 'changed', type: 'Stack', props: ['children', 'visible'] },
      { id: 'text', change: 'removed', type: 'Text' },
    ]);
  });
});
