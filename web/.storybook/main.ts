import type { StorybookConfig } from '@storybook/nextjs-vite';

// Each team component has a story next to it (src/domains/<team>/<Name>.stories.tsx): the way to see and try
// a component without running the whole stack. `npm run storybook` serves them.
const config: StorybookConfig = {
  stories: ['../src/domains/**/*.stories.@(ts|tsx)'],
  framework: '@storybook/nextjs-vite',
  core: { disableTelemetry: true },
};
export default config;
