import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const repository = 'dawidgibaszek/codexswap';
const latest = 'https://api.github.com/repos/' + repository + '/releases/latest';
const headers = { 'User-Agent': 'CodexSwap' };
const maxInstaller = 256 * 1024 * 1024;
const versionPattern = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

function newerThan(candidate, current) {
  const left = versionPattern.exec(candidate);
  const right = versionPattern.exec(current);
  if (!left || !right) return false;
  for (let i = 1; i <= 3; i++) {
    const difference = Number(left[i]) - Number(right[i]);
    if (difference) return difference > 0;
  }
  return false;
}

export async function checkUpdate(current, request = fetch) {
  let release;
  try {
    const result = await request(latest, { redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { ...headers, Accept: 'application/vnd.github+json' } });
    if (!result.ok) throw new Error();
    release = await result.json();
  } catch { throw new Error('UPDATE_CHECK_FAILED'); }
  if (typeof release?.tag_name !== 'string' || !release.tag_name.startsWith('v')) throw new Error('UPDATE_CHECK_FAILED');
  const version = release.tag_name.slice(1);
  if (release.draft || release.prerelease || !newerThan(version, current)) return null;
  const name = 'CodexSwap-Setup-' + version + '-win-x64.exe';
  const url = 'https://github.com/' + repository + '/releases/download/v' + version + '/' + name;
  const asset = Array.isArray(release.assets) && release.assets.find((item) => item?.name === name);
  if (!asset || asset.browser_download_url !== url || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)
      || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > maxInstaller) throw new Error('UPDATE_ASSET_INVALID');
  return { version, name, url, digest: asset.digest.slice(7), size: asset.size };
}

export async function downloadUpdate(update, launch, request = fetch) {
  const directory = await mkdtemp(path.join(tmpdir(), 'codexswap-update-'));
  const file = path.join(directory, update.name);
  let launched = false;
  try {
    const signal = AbortSignal.timeout(300000);
    const options = { headers, signal, redirect: 'manual' };
    let result = await request(update.url, options);
    if ([301, 302, 303, 307, 308].includes(result.status)) {
      let destination;
      try { destination = new URL(result.headers.get('location')); } catch { throw new Error('UPDATE_ASSET_INVALID'); }
      if (destination.protocol !== 'https:' || destination.hostname !== 'release-assets.githubusercontent.com'
          || destination.port || destination.username || destination.password) throw new Error('UPDATE_ASSET_INVALID');
      await result.body?.cancel();
      result = await request(destination.toString(), options);
    }
    if (!result.ok || !result.body) throw new Error('UPDATE_DOWNLOAD_FAILED');
    let size = 0;
    const hash = createHash('sha256');
    const verify = new Transform({
      transform(chunk, _encoding, callback) {
        size += chunk.length;
        if (size > update.size) return callback(new Error('UPDATE_ASSET_INVALID'));
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(result.body), verify, createWriteStream(file, { flags: 'wx' }), { signal });
    if (size !== update.size || hash.digest('hex') !== update.digest) throw new Error('UPDATE_ASSET_INVALID');
    if (await launch(file)) throw new Error('UPDATE_LAUNCH_FAILED');
    launched = true;
  } catch (error) {
    if (['UPDATE_ASSET_INVALID', 'UPDATE_LAUNCH_FAILED'].includes(error.message)) throw error;
    throw new Error('UPDATE_DOWNLOAD_FAILED');
  } finally {
    if (!launched) await rm(directory, { recursive: true, force: true });
  }
}
