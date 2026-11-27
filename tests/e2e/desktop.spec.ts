import { _electron as electron, expect, test } from '@playwright/test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('Windows desktop uses SQLite, isolated preload and distinct Demo state', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'codex-manager-desktop-test-'));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const application = await electron.launch({ args: ['.', '--user-data-dir=' + root], env, timeout: 25000 });
  try {
    const statePath = await application.evaluate(({ app }) => app.getPath('userData'));
    expect(path.resolve(statePath).toLowerCase()).toBe(path.resolve(root).toLowerCase());
    const page = await application.firstWindow();
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await expect(page.getByText('No accounts added yet')).toBeVisible();
    await expect(page.getByText('Codex CLI', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => [typeof window.manager, typeof Reflect.get(window, 'require'), typeof Reflect.get(window, 'process')]))
      .toEqual(['object', 'undefined', 'undefined']);
    expect(await page.evaluate(() => window.manager!.run('__proto__'))).toEqual({ error: 'INVALID_INPUT' });
    expect(await page.evaluate(() => fetch('https://example.invalid/blocked').then(() => 'connected', () => 'blocked'))).toBe('blocked');
    await expect.poll(async () => (await page.evaluate(() => window.manager!.run('snapshot'))).value).toMatchObject({ busy: null });
    const add = await page.evaluate(() => window.manager!.run('add', { name: 'Desktop fixture', color: 'indigo', avatar: 'DF' }));
    expect(add.error).toBeUndefined();
    await expect(page.getByText('Desktop fixture', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Explore demo' }).click();
    await expect(page.locator('.profile-card')).toHaveCount(6);
    await expect(page.getByText('Desktop fixture', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.manager!.run('add', { name: 'Blocked in demo', color: 'teal', avatar: '' }))).toEqual({ error: 'BUSY' });
    await page.getByRole('button', { name: 'Exit demo' }).first().click();
    await expect(page.getByText('Desktop fixture', { exact: true })).toBeVisible();
    await page.getByRole('navigation').getByRole('button', { name: 'Security' }).click();
    await page.getByRole('button', { name: 'Run security check' }).click();
    await expect.poll(async () => (await page.evaluate(() => window.manager!.run('snapshot'))).value)
      .toMatchObject({ security: { profilePaths: true, renderer: true, localOrigin: true } });
    await expect(page.getByText('Passed', { exact: true })).toHaveCount(5);
    await mkdir('artifacts/screenshots', { recursive: true });
    await page.screenshot({ path: 'artifacts/screenshots/16-desktop-security.png', animations: 'disabled' });
    const nav = page.getByRole('navigation');
    for (const name of ['Accounts', 'Integrations', 'Usage', 'Sessions', 'Automation', 'Activity', 'Settings', 'Overview']) {
      await nav.getByRole('button', { name, exact: true }).click();
      await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
    }
    await page.screenshot({ path: 'artifacts/screenshots/17-desktop-overview.png', animations: 'disabled' });
  } finally {
    await application.close();
    await rm(root, { recursive: true, force: true });
  }
});
