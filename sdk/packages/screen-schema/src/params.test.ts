import { describe, expect, it } from 'vitest';
import { paramHint } from './params.js';

describe('the params hint', () => {
  it('shows the example a screen gives, for the params it needs', () => {
    expect(paramHint({ id: { type: 'id', required: true, example: 'x7' } })).toBe('id=x7');
  });
  it('never invents an id: without an example it says <id>', () => {
    expect(paramHint({ id: { type: 'id', required: true } })).toBe('id=<id>');
  });
  it('shows choices and examples, and leaves paging params out', () => {
    expect(paramHint({ search: { type: 'text', example: 'abc' }, status: { type: 'choice', choices: ['open', 'done'] }, after: { type: 'text' } })).toBe('search=abc&status=open');
  });
  it('is empty when there is nothing to show', () => {
    expect(paramHint(undefined)).toBe('');
    expect(paramHint({ after: { type: 'text' } })).toBe('');
  });
});
