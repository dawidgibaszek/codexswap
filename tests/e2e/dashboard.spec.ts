import { expect, test, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { makeDemo } from '../../src/model';

const screenshots = 'artifacts/screenshots';
const shot = (page: Page, name: string) => page.screenshot({ path: screenshots + '/' + name + '.png', fullPage: true, animations: 'disabled' });

test('navigate, capture and use the six-account Demo without external requests', async ({ page }) => {
  await mkdir(screenshots, { recursive: true });
  const remoteRequests: string[] = [];
  page.on('request', (request) => { if (!request.url().startsWith('http://127.0.0.1:4173/')) remoteRequests.push(request.url()); });
  await page.goto('/');
  const nav = page.getByRole('navigation');
  await expect(page.getByText('Demo workspace', { exact: false })).toBeVisible();
  await expect(page.locator('.profile-card')).toHaveCount(6);
  await expect(page.locator('.profile-card').filter({ hasText: 'Studio Primary' }).getByRole('progressbar', { name: '5h window' }))
    .toHaveAttribute('aria-valuetext', '76% left');
  await shot(page, '01-overview-dark');

  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog', { name: 'Search' });
  await expect(search).toBeVisible();
  await search.getByRole('textbox').fill('accounts');
  await search.getByRole('button', { name: 'Accounts' }).click();
  await expect(page.getByRole('heading', { name: 'Accounts', exact: true })).toBeVisible();
  await shot(page, '02-accounts-six-profiles');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(7);
  await page.getByRole('button', { name: 'Cards', exact: true }).click();
  await page.getByPlaceholder('Search profiles…').fill('Research');
  await expect(page.locator('.profile-card')).toHaveCount(1);
  await page.getByPlaceholder('Search profiles…').clear();
  const account = page.locator('.profile-card').filter({ hasText: 'Product Engineering' });
  await account.getByRole('button', { name: 'Select account', exact: true }).click();
  const accountPicker = page.getByRole('dialog', { name: 'Use selected account' });
  await expect(accountPicker.getByText('Product Engineering', { exact: true })).toBeVisible();
  await expect(accountPicker.getByRole('button', { name: 'Open VS Code with this account' })).toBeEnabled();
  await accountPicker.getByRole('button', { name: 'Update shared sign-in' }).click();
  await expect(page.getByRole('status')).toHaveText(/Simulated change of standard CLI login/);

  await page.getByRole('button', { name: 'Add account', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await shot(page, '03-account-wizard');
  await page.getByLabel('Profile name').fill('Additional workspace');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Profile created' })).toBeVisible();
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.locator('.profile-card')).toHaveCount(7);

  await nav.getByRole('button', { name: 'Integrations', exact: true }).click();
  await expect(page.locator('.client-card')).toHaveCount(3);
  await shot(page, '04-integrations');
  await nav.getByRole('button', { name: 'Usage', exact: true }).click();
  await expect(page.getByRole('progressbar')).toHaveCount(8);
  await expect(page.getByRole('progressbar', { name: '5h window' }).first()).toHaveAttribute('aria-valuetext', '76% left');
  await shot(page, '05-usage');

  await nav.getByRole('button', { name: 'Sessions', exact: true }).click();
  await page.getByRole('combobox', { name: 'Session profile' }).selectOption('demo-0');
  await expect(page.getByText('studio-portal', { exact: true })).toBeVisible();
  await shot(page, '06-sessions');
  await page.getByRole('button', { name: 'Favorites', exact: true }).click();
  await expect(page.getByText('design-system', { exact: true })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Session profile' }).selectOption('demo-1');
  await expect(page.getByText('This profile has no saved local sessions yet.')).toBeVisible();
  await nav.getByRole('button', { name: 'Accounts', exact: true }).click();
  const primary = page.locator('.profile-card').filter({ hasText: 'Studio Primary' });
  await primary.getByLabel('Profile actions', { exact: true }).click();
  await primary.getByRole('button', { name: 'Recent sessions', exact: true }).click();
  await expect(page.getByText('studio-portal', { exact: true })).toBeVisible();

  await nav.getByRole('button', { name: 'Accounts', exact: true }).click();
  await primary.getByRole('button', { name: 'Open new CLI session', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Open Codex CLI' });
  await expect(picker.getByText('studio-portal', { exact: true })).toBeVisible();
  await picker.getByPlaceholder('Find a session…').fill('design');
  await expect(picker.getByText('studio-portal', { exact: true })).toHaveCount(0);
  await expect(picker.getByText('design-system', { exact: true })).toBeVisible();
  await picker.getByPlaceholder('Find a session…').clear();
  await shot(page, '18-cli-picker');
  await picker.getByRole('button', { name: 'Open standard CLI history', exact: true }).click();
  await expect(picker).toHaveCount(0);
  await account.getByRole('button', { name: 'Open new CLI session', exact: true }).click();
  await expect(picker.getByText('This profile has no saved local sessions yet.')).toBeVisible();
  await picker.getByRole('button', { name: 'Start a new session', exact: true }).click();
  await expect(picker).toHaveCount(0);

  await nav.getByRole('button', { name: 'Automation', exact: true }).click();
  await shot(page, '07-automation');
  await page.getByRole('button', { name: 'Simulate limit', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(/Usage limit reached/);
  await shot(page, '08-limit-notification');
  await page.getByRole('button', { name: 'Simulate integration failure', exact: true }).click();
  await nav.getByRole('button', { name: 'Integrations', exact: true }).click();
  await expect(page.getByText('Not detected', { exact: true })).toBeVisible();
  await shot(page, '09-integration-error');
  await nav.getByRole('button', { name: 'Activity', exact: true }).click();
  await shot(page, '10-activity');
  await nav.getByRole('button', { name: 'Security', exact: true }).click();
  await page.getByRole('button', { name: 'Run security check' }).click();
  await expect(page.getByText('Passed', { exact: true })).toHaveCount(2);
  await shot(page, '11-security');
  await nav.getByRole('button', { name: 'Settings', exact: true }).click();
  await shot(page, '12-settings');
  await page.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('light');
  await nav.getByRole('button', { name: 'Overview', exact: true }).click();
  await shot(page, '13-overview-light');

  await page.setViewportSize({ width: 680, height: 780 });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await nav.getByRole('button', { name: 'Accounts', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Accounts', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(680);
  await shot(page, '14-narrow');
  expect(remoteRequests).toEqual([]);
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
          items: saved ? [{ id: 'newly-saved', name: 'New conversation', cwd: 'C:/Workspace', source: 'demo-0',
            updatedAt: Date.now(), status: 'idle', canResume: true, favorite: false }] : [],
          more: false, unavailable: [{ id: 'demo-1', error: 'PROFILE_CONFIG_UNSUPPORTED' }],
        } };
        return { error: 'INVALID_INPUT' };
      },
    };
  }, makeDemo());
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
        if (action === 'sessions' && data?.id === 'demo-1') return { value: { items: [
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
  }, makeDemo());
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: 'Usage', exact: true }).click();
  await page.locator('.usage-row').filter({ hasText: 'Product Engineering' }).getByRole('button', { name: 'Open new CLI session' }).click();
  const picker = page.getByRole('dialog', { name: 'Open Codex CLI' });
  await picker.getByRole('button', { name: 'Start a new session' }).click();
  await expect(picker).toBeVisible();
  await expect(picker.getByText('chosen-project', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(async () => (await window.manager!.run('recordedResume')).value)).toBe('cli/demo-1/saved-work');
});
