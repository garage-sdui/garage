import { defineConfig } from '@playwright/test';

// Runs against the stack in Docker. PW_CHANNEL=msedge (or chrome) uses a browser already installed.
export default defineConfig({
  testDir: '.', testMatch: '*.spec.mjs', timeout: 60_000, workers: 1, retries: 0, reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:5200', channel: process.env.PW_CHANNEL || undefined, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
});
