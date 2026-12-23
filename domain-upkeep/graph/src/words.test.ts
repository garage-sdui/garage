import { describe, expect, it } from 'vitest';
import { thisWeek, whenOf } from './words.js';

describe('when a job is, in words', () => {
  it('names a half day, a whole day, and a longer time', () => {
    expect(whenOf('2026-12-21', 0, 1)).toBe('Mon, Dec 21, morning');
    expect(whenOf('2026-12-21', 9, 1)).toBe('Fri, Dec 25, afternoon');
    expect(whenOf('2026-12-21', 2, 2)).toBe('Tue, Dec 22, all day');
    expect(whenOf('2026-12-21', 1, 3)).toBe('Mon, Dec 21, afternoon to Tue, Dec 22, afternoon');
  });
  it('knows this week from any moment in it', () => {
    for (const day of ['2026-12-21T00:00:00Z', '2026-12-23T18:00:00Z', '2026-12-27T23:59:00Z']) expect(thisWeek(new Date(day))).toBe('2026-12-21');
  });
});
