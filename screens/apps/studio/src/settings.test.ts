import { describe, expect, it } from 'vitest';
import { directPublish } from './settings';

describe('publishing straight from the Studio', () => {
  it('is on unless it is switched off', () => {
    for (const value of [undefined, '', 'true']) expect(directPublish({ STUDIO_DIRECT_PUBLISH: value }), String(value)).toBe(true);
    for (const value of ['false', 'FALSE', ' false ', '0']) expect(directPublish({ STUDIO_DIRECT_PUBLISH: value }), value).toBe(false);
  });
});
