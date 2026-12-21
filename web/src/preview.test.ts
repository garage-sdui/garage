import { describe, expect, it } from 'vitest';
import { PREVIEW_COOKIE, previewFrom } from './preview';

describe('which preview space a request asks for', () => {
  it('takes a space name as the registry writes it', () => {
    expect(previewFrom('pr-123')).toBe('pr-123');
    expect(previewFrom('new-help-page')).toBe('new-help-page');
  });
  it('takes nothing else: not a path, not a space, not the word off, not nothing', () => {
    for (const bad of ['../x', 'PR 1', 'a', 'pr-', 'off', '', undefined, null, 'x'.repeat(40)]) expect(previewFrom(bad), String(bad)).toBeUndefined();
  });
  it('is kept in a cookie the browser side can read', () => {
    expect(PREVIEW_COOKIE).toBe('garage_preview');
  });
});
