import { checkScreenFile, type ScreenFile } from '@garage/screen-schema';
import { describe, expect, it } from 'vitest';
import { diffLines } from './diff.js';
import { addElement, moveElement, outline, propFields, removeElement, setProp } from './edit.js';

const base: ScreenFile = { id: 'sample.help', title: 'Help', layout: { root: 'page', elements: { page: { type: 'Stack', props: {}, children: ['a'] }, a: { type: 'Text', props: { text: 'Hi' } } } } };

describe('studio edits', () => {
  it('adds a component that passes the checks as it is, and gives it its own id', () => {
    const one = addElement(base, 'Heading');
    expect(checkScreenFile(one.file)).toEqual([]);
    expect(addElement(one.file, 'Heading').id).not.toBe(one.id);
    expect(outline(one.file).map((r) => r.type)).toEqual(['Stack', 'Text', 'Heading']);
  });
  it('moves, removes and changes props', () => {
    const { file, id } = addElement(base, 'Heading');
    expect(outline(moveElement(file, id, -1)).map((r) => r.id)).toEqual(['page', id, 'a']);
    expect(Object.keys(removeElement(file, id).layout.elements)).toEqual(['page', 'a']);
    expect(setProp(base, 'a', 'text', 'Bye').layout.elements.a!.props.text).toBe('Bye');
    expect(propFields('Text').map((f) => f.name)).toEqual(['text', 'tone']);
  });
  it('compares two texts line by line', () => {
    expect(diffLines('a\nb', 'a\nc').map((l) => l.kind)).toEqual(['same', 'del', 'add']);
  });
});
