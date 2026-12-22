import { describe, expect, it } from 'vitest';
import { SAMPLE_MODULE, SAMPLE_PERSON, SAMPLE_SDL, sampleDetail, sampleScreen } from './index.js';

describe('the sample module', () => {
  it('names itself and keeps every screen in its own namespace', () => {
    expect(SAMPLE_PERSON.namespace).toBe(SAMPLE_MODULE.id);
    expect(SAMPLE_MODULE.screens.every((s) => s.startsWith(`${SAMPLE_MODULE.id}.`))).toBe(true);
    expect(SAMPLE_MODULE.flags.every((f) => f.startsWith(`${SAMPLE_MODULE.id}-`))).toBe(true);
  });
  it('makes screens that can be changed in one place', () => {
    expect(sampleScreen().id).toBe('sample.help');
    expect(sampleScreen({ id: 'sample.other' }, 'Hi').layout.elements.p?.props.text).toBe('Hi');
    expect(sampleDetail().params).toEqual({ id: { type: 'id', required: true } });
  });
  it('has a schema that is a federation subgraph', () => {
    expect(SAMPLE_SDL).toContain('@key(fields: "id")');
  });
});
