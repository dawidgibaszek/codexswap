import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { checkUpdate, downloadUpdate } from '../desktop/update.mjs';

const version = '0.1.20';
const name = 'CodexSwap-Setup-' + version + '-win-x64.exe';
const url = 'https://github.com/dawidgibaszek/codexswap/releases/download/v' + version + '/' + name;
const installer = 'installer fixture';
const digest = createHash('sha256').update(installer).digest('hex');
const asset = { name, size: installer.length, digest: 'sha256:' + digest, browser_download_url: url };
const release = { tag_name: 'v' + version, assets: [asset], draft: false, prerelease: false };

test('update discovery requires a newer stable version and an official asset with a digest', async () => {
  const request = (release) => async (url) => {
    assert.equal(url, 'https://api.github.com/repos/dawidgibaszek/codexswap/releases/latest');
    return Response.json(release);
  };
  assert.deepEqual(await checkUpdate('0.1.9', request(release)), { version, name, url, digest, size: installer.length });
  assert.equal(await checkUpdate(version, request(release)), null);
  assert.equal(await checkUpdate('0.2.0', request(release)), null);
  assert.equal(await checkUpdate('0.1.9', request({ ...release, prerelease: true })), null);
  await assert.rejects(checkUpdate('0.1.9', request({ ...release, assets: [{ ...asset, digest: null }] })), /UPDATE_ASSET_INVALID/);
});

test('the updater launches only a verified download and rejects redirects outside GitHub', async (t) => {
  const update = { version, name, url, digest, size: installer.length };
  const cdn = 'https://release-assets.githubusercontent.com/fixture';
  await downloadUpdate(update, async (file) => {
    t.after(() => rm(path.dirname(file), { recursive: true, force: true }));
    assert.equal(await readFile(file, 'utf8'), installer);
  }, async (url) => url === cdn ? new Response(installer) : Response.redirect(cdn));
  const rejectLaunch = () => assert.fail('An invalid installer reached the launcher');
  await assert.rejects(downloadUpdate(update, rejectLaunch, async () => new Response('x'.repeat(installer.length))), /UPDATE_ASSET_INVALID/);
  await assert.rejects(downloadUpdate(update, rejectLaunch, async () => Response.redirect('https://example.com/file')), /UPDATE_ASSET_INVALID/);
});
