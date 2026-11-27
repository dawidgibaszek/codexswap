import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 50000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:4173', viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' },
  webServer: { command: 'npm run build && npm exec vite preview -- --host 127.0.0.1', url: 'http://127.0.0.1:4173' },
});
