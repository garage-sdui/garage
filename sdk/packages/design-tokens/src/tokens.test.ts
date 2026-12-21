import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { colors } from './tokens.mjs';
import { COLORS } from './native.js';

describe('design tokens', () => {
  it('the generated CSS and the phone values match tokens.mjs', () => {
    const css = readFileSync(new URL('./theme.css', import.meta.url), 'utf8');
    for (const [name, value] of Object.entries(colors)) expect(css).toContain(`--color-${name}: ${value};`);
    expect(COLORS.accentStrong).toBe(colors['accent-strong']);
  });
  it('has enough contrast for text on paper and on the accent', () => {
    const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
    const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
    for (const [fg, bg] of [['ink', 'paper'], ['muted', 'paper'], ['on-accent', 'accent'], ['on-accent', 'accent-strong'], ['success', 'surface'], ['danger', 'surface'], ['warning', 'surface'], ['info', 'surface']] as const) {
      expect(ratio(colors[fg], colors[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
