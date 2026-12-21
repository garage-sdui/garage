// Builds the app for the browser, with the gateway's address baked in: node scripts/export-web.mjs <out>
import { spawnSync } from 'node:child_process';
const [out = 'dist-web'] = process.argv.slice(2);
const r = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out], {
  stdio: 'inherit', shell: process.platform === 'win32',
  env: { ...process.env, EXPO_PUBLIC_GATEWAY_URL: process.env.EXPO_PUBLIC_GATEWAY_URL ?? 'http://127.0.0.1:5400/graphql', EXPO_PUBLIC_IDENTITY_URL: process.env.EXPO_PUBLIC_IDENTITY_URL ?? 'http://127.0.0.1:5430', EXPO_NO_TELEMETRY: '1', CI: '1' },
});
process.exit(r.status ?? 1);
