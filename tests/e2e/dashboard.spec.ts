import { expect, test, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { blank, type Snapshot } from '../../src/model';
import packageInfo from '../../package.json' with { type: 'json' };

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

test('manual reset balance appears across account views and selectors show remaining capacity', async ({ page }) => {
  const snapshot = fixture();
  const now = Date.now();
  snapshot.profiles[0] = { ...snapshot.profiles[0], resetCredits: 2, updated: now,
    windows: [{ key: 'primary', used: 30, minutes: 300, reset: now + 3600000 }] };
  snapshot.profiles[1] = { ...snapshot.profiles[1], resetCredits: 0 };
  await page.addInitScript((state) => {
    let receive: ((state: Snapshot) => void) | undefined;
    window.manager = {
      watch: (callback) => { receive = callback; return () => {}; },
      navigate: () => () => {},
      run: async (action, data) => {
        if (action === 'snapshot') return { value: state };
        if (action === 'redeemReset' && data?.id === 'fixture-0') {
          state.profiles[0] = { ...state.profiles[0], resetCredits: 1, windows: state.profiles[0].windows.map((w) => ({ ...w, used: 0 })) };
          receive?.(state);
          return { value: { outcome: 'reset', refreshed: true } };
        }
        if (action === 'sessions' || action === 'sessionsCached') return { value: { items: [], more: false } };
        return { error: 'INVALID_INPUT' };
      },
    };
  }, snapshot);
  const nav = page.getByRole('navigation');
  await page.goto('/');
  await expect(page.getByText('Available manual resets')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Use reset', exact: true })).toHaveCount(1);
  await nav.getByRole('button', { name: 'Accounts', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use reset', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Manual resets' })).toBeVisible();
  await nav.getByRole('button', { name: 'Usage', exact: true }).click();
  const selector = page.getByRole('combobox', { name: 'Usage account' });
  await expect(selector.getByRole('option', { name: 'Studio Primary · 70% left (5 h)' })).toBeAttached();
  await page.getByRole('button', { name: 'Use reset', exact: true }).click();
  await expect(page.getByText('Manual reset used.')).toBeVisible();
  await expect(selector.getByRole('option', { name: 'Studio Primary · 100% left (5 h)' })).toBeAttached();
  await nav.getByRole('button', { name: 'Sessions', exact: true }).click();
  const history = page.getByRole('combobox', { name: 'Session profile' });
  await expect(history).toHaveValue('all');
  await expect(history.getByRole('option', { name: 'Studio Primary · 100% left (5 h)' })).toBeAttached();
});

test('usage refresh leaves navigation and the all-accounts skill inventory usable', async ({ page }) => {
  const snapshot = fixture();
  const now = Date.now();
  snapshot.profiles = snapshot.profiles.map((profile, index) => ({
    ...profile, updated: now,
    windows: [{ key: 'primary', used: 20 + index * 30, minutes: 300, reset: now + (index + 1) * 3600000 }],
  }));
  await page.addInitScript((state) => {
    window.manager = {
      watch: () => () => {},
      navigate: () => () => {},
      run: async (action) => {
        if (action === 'snapshot') return { value: { ...state, refreshingUsage: true } };
        if (action === 'listAllSkills') return { value: [
          { id: 'fixture-0', name: 'Studio Primary', items: ['review'] },
          { id: 'fixture-1', name: 'Product Engineering', items: ['release'] },
        ] };
        if (action === 'listRepositorySkills') return { value: null };
        if (action === 'sessions' || action === 'sessionsCached') return { value: { items: [], more: false } };
        return { error: 'INVALID_INPUT' };
      },
    };
  }, snapshot);
  await page.goto('/');
  const nav = page.getByRole('navigation');
  await nav.getByRole('button', { name: 'Usage', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Refreshing…' })).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Usage account' })).toHaveValue('all');
  await expect(page.getByText('Studio Primary · 80% left', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Product Engineering · 5 h' })).toHaveAttribute('aria-valuenow', '50');
  await expect(page.getByRole('heading', { name: 'Upcoming resets' })).toBeVisible();
  await nav.getByRole('button', { name: 'Skills', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Skills account' })).toHaveValue('all');
  await expect(page.getByText('review', { exact: true })).toBeVisible();
  await expect(page.getByText('release', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Search skills' }).fill('review');
  await expect(page.getByText('release', { exact: true })).toHaveCount(0);
  await nav.getByRole('button', { name: 'Sessions', exact: true }).click();
  await expect(page.getByRole('button', { name: 'New session' })).toBeEnabled();
});

test('sidebar checks for an update and installs the available version', async ({ page }) => {
  const [major, minor, patch] = packageInfo.version.split('.').map(Number);
  const updateVersion = [major, minor, patch + 1].join('.');
  await page.addInitScript(({ snapshot, updateVersion }) => {
    let checks = 0;
    let installed = false;
    window.manager = {
      watch: () => () => {},
      navigate: () => () => {},
      run: async (action) => {
        if (action === 'snapshot') return { value: snapshot };
        if (action === 'checkUpdate') return { value: { enabled: true, version: ++checks > 1 ? updateVersion : null } };
        if (action === 'installUpdate') { installed = true; return { value: true }; }
        if (action === 'fixtureInstalled') return { value: installed };
        return { error: 'INVALID_INPUT' };
      },
    };
  }, { snapshot: fixture(), updateVersion });
  await page.goto('/');
  const check = page.getByRole('button', { name: 'Check for updates' });
  await expect(check).toBeVisible();
  await check.click();
  const install = page.getByRole('button', { name: 'Install CodexSwap ' + updateVersion });
  await expect(install).toBeVisible();
  await install.click();
  await expect.poll(async () => (await page.evaluate(() => window.manager!.run('fixtureInstalled'))).value).toBe(true);
});

test('unsigned profile offers to copy its sign-in link next to sign in', async ({ page }) => {
  const snapshot = fixture();
  snapshot.settings = { ...snapshot.settings, language: 'pl' };
  snapshot.profiles[0] = { ...snapshot.profiles[0], auth: 'unknown', email: null };
  await page.addInitScript((initial) => {
    let sendSnapshot: (value: typeof initial) => void;
    window.manager = {
      watch: (callback) => { sendSnapshot = callback; return () => {}; },
      navigate: () => () => {},
      run: async (action, data) => {
        if (action === 'snapshot') return { value: initial };
        if (action === 'copyLoginLink' && data?.id === 'fixture-0') {
          sendSnapshot({ ...initial, busy: 'login', login: { profile: data.id, stage: 'copied', target: 'profile' } });
          return {};
        }
        if (action === 'cancelLogin') {
          sendSnapshot(initial);
          return {};
        }
        if (action === 'deviceLogin' && data?.id === 'fixture-0') {
          sendSnapshot({ ...initial, busy: 'login', login: { profile: data.id, stage: 'device', target: 'profile',
            device: { url: 'https://auth.openai.com/codex/device', code: 'TEST-1234' } } });
          return {};
        }
        if (action === 'copyDeviceLogin' && data?.id === 'fixture-0' && data.key === 'code') return { value: true };
        return { error: 'INVALID_INPUT' };
      },
    };
  }, snapshot);
  await page.goto('/');
  const profile = page.locator('.profile-card').filter({ hasText: 'Studio Primary' });
  await expect(profile.getByRole('button', { name: 'Zaloguj', exact: true })).toBeVisible();
  await profile.getByRole('button', { name: 'Kopiuj link', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Skopiowano link.');
  await page.getByRole('button', { name: 'Anuluj', exact: true }).click();
  await profile.getByRole('button', { name: 'Inny komputer', exact: true }).click();
  await expect(page.getByText('https://auth.openai.com/codex/device', { exact: true })).toBeVisible();
  await expect(page.getByText('TEST-1234', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Kopiuj kod', exact: true }).click();
  await expect(page.getByText('Skopiowano kod urządzenia.', { exact: true })).toBeVisible();
});

test('sessions choose accounts and models while keeping drafts with their tabs', async ({ page }, testInfo) => {
  await page.addInitScript((snapshot) => {
    const rows = snapshot.profiles.map((profile, index) => ({
      id: 'thread-' + index, name: 'Project ' + (index + 1), cwd: 'C:/Projects/project-' + index,
      source: profile.id, updatedAt: Date.now(), status: 'notLoaded', canResume: true, favorite: false,
    }));
    const tabs = new Map<string, import('../../src/model').Chat>();
    let receive: (chat: import('../../src/model').Chat) => void;
    window.manager = {
      watch: () => () => {},
      navigate: () => () => {},
      watchChat: (callback) => { receive = callback; return () => {}; },
      run: async (action, data) => {
        if (action === 'snapshot') return { value: snapshot };
        if (action === 'chatList') return { value: [] };
        if (action === 'sessions') return { value: { items: rows, more: false } };
        if (action === 'chatOpen' || (action === 'shareSession' && data?.key === 'chat')) {
          const row = rows.find(({ id }) => id === data?.thread)!;
          const target = action === 'shareSession' ? data?.target : data?.id;
          const account = snapshot.profiles.find(({ id }) => id === target)!.name;
          const tab = { id: row.id + '-' + target, thread: row.id, revision: 0, account, project: row.cwd, title: row.name, model: 'fixture',
            models: [{ id: 'fixture', label: 'Fixture' }, { id: 'alternate', label: 'Alternate' }],
            running: false, stopping: false, interruptible: false, disconnected: false, more: false, notice: null,
            approvals: [], messages: [{ id: 'history', role: 'assistant' as const, text: 'Saved **context**' }] };
          tabs.set(tab.id, tab);
          return { value: tab };
        }
        if (action === 'chatSelectModel') {
          const tab = tabs.get(data?.id as string)!;
          const updated = { ...tab, model: String(data?.value), revision: tab.revision + 1 };
          tabs.set(updated.id, updated);
          return { value: updated };
        }
        if (action === 'chatSend') {
          const tab = tabs.get(data?.id as string)!;
          const running = { ...tab, running: true, interruptible: true, revision: tab.revision + 1,
            messages: [...tab.messages, { id: 'prompt', role: 'user' as const, text: String(data?.value) }] };
          tabs.set(running.id, running);
          return { value: running };
        }
        if (action === 'chatInterrupt') {
          const tab = tabs.get(data?.id as string)!;
          receive({ ...tab, running: false, interruptible: false, revision: tab.revision + 1, notice: 'interrupted' });
          return { value: true };
        }
        if (action === 'chatClose') return { value: true };
        return { error: 'INVALID_INPUT' };
      },
    };
  }, fixture());
  await page.goto('/');
  await page.getByRole('button', { name: 'Sessions', exact: true }).click();
  const open = (name: string) => page.locator('.sessions-list > div').filter({ hasText: name })
    .getByRole('button', { name: 'Open in chat' }).click();
  const picker = page.getByRole('dialog', { name: 'Open in chat' });
  const account = picker.getByLabel('Account for this chat');
  await open('Project 1');
  await expect(account).toHaveValue('fixture-0');
  await picker.getByRole('button', { name: 'Open chat', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Message for Codex' });
  const model = page.getByRole('combobox', { name: 'Model', exact: true });
  await expect(page.locator('.chat-bubble strong')).toHaveText('context');
  await model.selectOption('alternate');
  await expect(model).toHaveValue('alternate');
  await composer.fill('first draft');
  const history = page.getByRole('navigation', { name: 'Open sessions' }).getByRole('button', { name: 'History' });
  await history.click();
  await open('Project 1');
  await account.selectOption('fixture-1');
  await expect(picker.getByText('A linked copy of the text messages will be opened on this account.')).toBeVisible();
  await picker.getByRole('button', { name: 'Open chat', exact: true }).click();
  await expect(composer).toHaveValue('');
  await expect(model).toHaveValue('fixture');
  await composer.fill('second prompt');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('.chat-message.user')).toContainText('second prompt');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Response stopped.');
  await page.getByRole('button', { name: 'Project 1 Studio Primary' }).click();
  await expect(composer).toHaveValue('first draft');
  await expect(model).toHaveValue('alternate');
  expect((await page.locator('.chat-tab').first().boundingBox())?.height).toBe((await history.boundingBox())?.height);
  await page.screenshot({ path: testInfo.outputPath('chat.png'), animations: 'disabled' });
  await page.locator('.chat-tab.selected').getByRole('button', { name: 'Close chat · Project 1' }).click();
  await expect(page.getByRole('button', { name: 'Project 1 Product Engineering' })).toBeVisible();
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
        if (action === 'sessions' && data?.id === 'all') return { value: { items: [
          { id: 'saved-work', source: 'fixture-1', cwd: 'C:/Projects/chosen-project', updatedAt: Date.now(), status: 'notLoaded', canResume: true, favorite: false },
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
  const picker = page.getByRole('dialog', { name: 'Open a session' });
  await expect(picker.getByRole('combobox', { name: 'Session profile' })).toHaveValue('all');
  await picker.getByRole('button', { name: 'Start a new CLI session' }).click();
  await expect(picker).toBeVisible();
  await expect(picker.getByText('chosen-project', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(async () => (await window.manager!.run('recordedResume')).value)).toBe('cli/fixture-1/saved-work');
});
