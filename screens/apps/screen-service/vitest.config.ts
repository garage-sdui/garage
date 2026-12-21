import { defineConfig } from 'vitest/config';

// One copy of graphql for the tests and for the @garage packages they use, so a schema built in a test is accepted there.
export default defineConfig({ test: { server: { deps: { inline: [/@garage\//] } } } });
