import { describe, expect, it } from 'vitest';
import { findViolations } from './check-domain-imports.mjs';
import { generate } from './domains-index.mjs';

const at = (path, ...imports) => ({ path, source: imports.map((spec) => `import x from '${spec}';`).join('\n') });

describe('what a team folder may import', () => {
  it('own files ok', () => {
    expect(findViolations([at('src/domains/vehicles/VinCard.tsx', './helpers', '../vehicles/other', './deep/more')])).toEqual([]);
  });
  it('core packages ok', () => {
    expect(findViolations([at('src/domains/vehicles/VinCard.tsx', 'react', 'react/jsx-runtime', 'react-native', 'next/link', '@garage/design-tokens/native', '@garage/contracts/props')])).toEqual([]);
  });
  it('other domain refused', () => {
    const [v, ...rest] = findViolations([at('src/domains/upkeep/Timeline.tsx', '../vehicles/VinCard')]);
    expect(rest).toEqual([]);
    expect(v).toContain('src/domains/upkeep/Timeline.tsx');
    expect(v).toContain('../vehicles/VinCard');
  });
  it('app code refused', () => {
    expect(findViolations([at('src/domains/vehicles/VinCard.tsx', '../../gateway', '../index')])).toHaveLength(2);
  });
  it('other packages refused', () => {
    expect(findViolations([at('src/domains/vehicles/VinCard.tsx', 'lodash', '@garage-teams/upkeep/web', '@garage/cli')])).toHaveLength(3);
  });
  it('every way of importing is seen', () => {
    const source = "export { a } from '../other/x';\nconst b = await import('../other/y');\nconst c = require('../other/z');\nimport '../other/side';\nimport type { T } from '../other/t';";
    expect(findViolations([{ path: 'src/domains/vehicles/A.tsx', source }])).toHaveLength(5);
  });
  it('a story may import Storybook, which is never shipped; any other file may not', () => {
    expect(findViolations([at('src/domains/vehicles/VinCard.stories.tsx', '@storybook/nextjs-vite', 'storybook/test', './VinCard')])).toEqual([]);
    expect(findViolations([at('src/domains/vehicles/VinCard.tsx', '@storybook/nextjs-vite')])).toHaveLength(1);
    expect(findViolations([at('src/domains/vehicles/VinCard.stories.tsx', 'lodash')])).toHaveLength(1);
  });
  it('the generated files at the top of src/domains are not a team folder', () => {
    expect(findViolations([at('src/domains/index.ts', './vehicles/VinCard', '@garage/components-web'), at('src/domains/ids.ts')])).toEqual([]);
  });
});

describe('the index of team components', () => {
  const files = ['vehicles/VinCard.tsx', 'vehicles/helpers.ts', 'vehicles/VinCard.stories.tsx', 'upkeep/Timeline.tsx', 'README.md'];
  it('registers each component under namespace.Name and lists its id', () => {
    const { index, ids } = generate(files, 'web');
    expect(index).toContain("import { registerComponent } from '@garage/components-web';");
    expect(index).toContain("import { Timeline as upkeepTimeline } from './upkeep/Timeline';");
    expect(index).toContain("registerComponent('vehicles.VinCard', vehiclesVinCard as never);");
    expect(index).not.toContain('helpers');
    expect(index).not.toContain('stories');
    expect(ids).toContain('["upkeep.Timeline.v1","vehicles.VinCard.v1"]');
  });
  it('registers for the phone app from its own package', () => {
    expect(generate(files, 'native').index).toContain("from '@garage/components-native'");
  });
  it('is the same every time, whatever order the files come in', () => {
    expect(generate([...files].reverse(), 'web')).toEqual(generate(files, 'web'));
  });
  it('is empty and valid with no team folder', () => {
    const { index, ids } = generate([], 'web');
    expect(index).toContain('export function registerDomains(): void {\n}');
    expect(ids).toContain('= []');
  });
});
