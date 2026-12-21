import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { colors, fonts, radius, spacing, text, widths } from '../src/tokens.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
mkdirSync(root, { recursive: true });
const rem = (px) => `${px / 16}rem`;

const theme = ['/* Made by npm run tokens:update from tokens.mjs. Do not edit. Tailwind sees only these. */', '@theme {', '  --*: initial;', '  --breakpoint-sm: 40rem;', '  --breakpoint-md: 48rem;', '  --breakpoint-lg: 64rem;',
  ...Object.entries(colors).map(([k, v]) => `  --color-${k}: ${v};`),
  ...Object.entries(spacing).map(([k, v]) => `  --spacing-${k}: ${rem(v)};`),
  '  --spacing: 0.25rem;',
  ...Object.entries(widths).map(([k, v]) => `  --max-width-${k}: ${v}rem;`),
  ...Object.entries(radius).map(([k, v]) => `  --radius-${k}: ${rem(v)};`),
  `  --font-sans: ${fonts.sans};`, `  --font-display: ${fonts.display};`,
  ...Object.entries(text).map(([k, v]) => `  --text-${k}: ${rem(v)};`),
  '}', ''].join('\n');
writeFileSync(join(root, 'theme.css'), theme);

const vars = [':root {', ...Object.entries(colors).map(([k, v]) => `  --color-${k}: ${v};`), ...Object.entries(spacing).map(([k, v]) => `  --space-${k}: ${rem(v)};`), ...Object.entries(radius).map(([k, v]) => `  --radius-${k}: ${rem(v)};`), `  --font-sans: ${fonts.sans};`, `  --font-display: ${fonts.display};`, '}', ''];
writeFileSync(join(root, 'tokens.css'), `/* Made by npm run tokens:update. Plain variables, for pages that do not use Tailwind. */\n${vars.join('\n')}`);

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const native = [
  '// Made by npm run tokens:update. The same values as the Tailwind theme, as numbers and colours for React Native.',
  `export const COLORS = ${JSON.stringify(Object.fromEntries(Object.entries(colors).map(([k, v]) => [camel(k), v])), null, 2)} as const;`,
  `export const SPACE = ${JSON.stringify(spacing)} as const;`,
  `export const RADIUS = ${JSON.stringify(radius)} as const;`,
  `export const TEXT = ${JSON.stringify(Object.fromEntries(Object.entries(text).map(([k, v]) => [camel(k), v])))} as const;`, '',
].join('\n');
writeFileSync(join(root, 'native.ts'), native);
writeFileSync(join(root, 'index.ts'), `export * from './native.js';\nexport const TONE_NAMES = ['default', 'muted', 'success', 'warning', 'danger', 'info'] as const;\nexport const SPACE_NAMES = ['sm', 'md', 'lg'] as const;\n`);
console.log('design tokens written');
