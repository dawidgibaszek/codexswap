import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const base = 'release';
const installer = 'Codex Manager Setup ' + version + '.exe';
const blockMap = installer + '.blockmap';
const sbom = 'sbom.cdx.json';
await Promise.all([access(path.join(base, installer)), access(path.join(base, blockMap))]);

const inventory = execFileSync(process.execPath, [process.env.npm_execpath, 'sbom', '--sbom-format', 'cyclonedx'], {
  encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, windowsHide: true,
});
JSON.parse(inventory);
await writeFile(path.join(base, sbom), inventory);

const entries = [];
for (const file of [installer, blockMap, sbom]) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path.join(base, file))) hash.update(chunk);
  entries.push(hash.digest('hex') + '  ' + file);
}
const checksums = entries.join('\n') + '\n';
await writeFile(path.join(base, 'SHA256SUMS.txt'), checksums);
process.stdout.write(checksums);
