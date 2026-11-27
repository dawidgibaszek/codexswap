import { expect, test, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { blank, type Snapshot } from '../../src/model';

const screenshots = 'artifacts/screenshots';
function fixture(): Snapshot {
  const now = Date.now();
  const profile = (id: string, name: string) => ({ id, name, email: name.toLowerCase().replaceAll(' ', '.') + '@example.com',
    color: 'indigo', avatar: '', plan: 'plus', auth: 'signedIn' as const, state: 'available' as const,
    checked: now, created: now, windows: [], updated: null, running: false, error: null });
  return { ...blank, profiles: [profile('fixture-0', 'Studio Primary'), profile('fixture-1', 'Product Engineering')],
    selected: 'fixture-0', cliProfile: 'fixture-0', clients: [
      { key: 'cli', detected: true, running: false, version: '0.172.0', extension: null, supported: true },
      { key: 'ide', detected: false, running: false, version: null, extension: null, supported: false },
      { key: 'desktop', detected: false, running: false, version: null, extension: null, supported: false },
    ] };
}
const shot = (page: Page, name: string) => page.screenshot({ path: screenshots + '/' + name + '.png', fullPage: true, animations: 'disabled' });

test('sidebar checks for an update and installs the available version', async ({ page }) => {
  await page.addInitScript((snapshot) => {
    let checks = 0;
    let installed = false;
    window.manager = {
      watch: () => () => {},
      navigate: () => () => {},
      run: async (action) => {
        if (action === 'snapshot') return { value: snapshot };
        if (action === 'checkUpdate') return { value: { enabled: true, version: ++checks > 1 ? '0.1.19' : null } };
        if (action === 'installUpdate') { installed = true; return { value: true }; }
        if (action === 'fixtureInstalled') return { value: installed };
        return { error: 'INVALID_INPUT' };
      },
    };
  }, fixture());
  await page.goto('/');
  const check = page.getByRole('button', { name: 'Check for updates' });
  await expect(check).toBeVisible();
  await check.click();
  const install = page.getByRole('button', { name: 'Install CodexSwap 0.1.19' });
  await expect(install).toBeVisible();
  await install.click();
  await expect.poll(async () => (await page.evaluate(() => window.manager!.run('fixtureInstalled'))).value).toBe(true);
});

test('loading skeleton while the desktop service initializes', async ({ page }) => {
  await page.addInitScript(() => {
    window.manager = {
      run: () => new Promise(() => {}),
      watch: () => () => {},
      navigate: () => () => {},
    };
  });
  await page.goto('/');
  await expect(page.getByLabel('Loading')).toBeVisible();
  await shot(page, '15-loading');
});

test('shared history refreshes when returning to the window and identifies unreadable profiles', async ({ page }) => {
  await page.addInitScript((snapshot) => {
    let saved = false;
    window.manager = {
      watch: () => () => {},
      navigate: () => () => {},
      run: async (action) => {
        if (action === 'snapshot') return { value: snapshot };
        if (action === 'fixtureSaved') { saved = true; return {}; }
        if (action === 'sessions') return { value: {
          items: saved ? [{ id: 'newly-saved', name: 'New conversation', cwd: 'C:/Workspace', source: 'fixture-0',
            updatedAt: Date.now(), status: 'idle', canResume: true, favorite: false }] : [],
          more: false, unavailable: [{ id: 'fixture-1', error: 'PROFILE_CONFIG_UNSUPPORTED' }],
        } };
        return { error: 'INVALID_INPUT' };
      },
    };
  }, fixture());
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: 'Sessions', exact: true }).click();
  await expect(page.getByText(/Product Engineering · .*config.toml/)).toBeVisible();
  await page.evaluate(async () => {
    await window.manager!.run('fixtureSaved');
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.getByText('New conversation', { exact: true })).toBeVisible();
});

test('launch picker passes the selected account and saved session to the desktop backend', async ({ page }) => {
  await page.addInitScript((snapshot) => {
    let resume = '';
    window.manager = {
      watch: () => () => {},
      navigate: () => () => {},
      run: async (action, data) => {
        if (action === 'snapshot') return { value: snapshot };
        if (action === 'sessions' && data?.id === 'fixture-1') return { value: { items: [
          { id: 'saved-work', cwd: 'C:/Projects/chosen-project', updatedAt: Date.now(), status: 'notLoaded', canResume: true, favorite: false },
        ], more: false } };
        if (action === 'open') {
          if (!data?.thread) return { value: false };
          resume = [data.key, data.id, data.thread].join('/');
          return { value: true };
        }
        if (action === 'recordedResume') return { value: resume };
        return { error: 'INVALID_INPUT' };
      },
    };
  }, fixture());
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: 'Usage', exact: true }).click();
  await page.locator('.usage-row').filter({ hasText: 'Product Engineering' }).getByRole('button', { name: 'Open new CLI session' }).click();
  const picker = page.getByRole('dialog', { name: 'Open Codex CLI' });
  await picker.getByRole('button', { name: 'Start a new session' }).click();
  await expect(picker).toBeVisible();
  await expect(picker.getByText('chosen-project', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(async () => (await window.manager!.run('recordedResume')).value)).toBe('cli/fixture-1/saved-work');
});
