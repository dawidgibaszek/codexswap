import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { importRepositorySkill, importRepositorySkills, importSkill, listSkills, skillSource } from '../desktop/skills.mjs';

const url = 'https://github.com/owner/repo/tree/main/skills/example';
const content = ['---\nname: example\ndescription: Test skill\n---\n', 'reference'];
const files = ['SKILL.md', 'references/guide.md'].map((name, index) => ({
  path: 'skills/example/' + name, mode: '100644', type: 'blob',
  sha: String(index + 1).repeat(40), size: Buffer.byteLength(content[index]),
}));

function github(entries, fail = false) {
  return async (url, { redirect }) => {
    assert.equal(new URL(url).host, 'api.github.com');
    assert.equal(redirect, 'error');
    if (url.includes('/trees/')) return Response.json({ tree: entries });
    const index = Number(url.at(-1)) - 1;
    if (fail && index === 1) return new Response(null, { status: 503 });
    return Response.json({ encoding: 'base64', content: Buffer.from(content[index]).toString('base64') });
  };
}

test('skill links select a GitHub folder or a single SKILL.md', () => {
  assert.equal(skillSource(url).singleFile, false);
  assert.equal(skillSource('https://github.com/owner/repo/blob/main/example/SKILL.md').name, 'example');
  assert.equal(skillSource('https://raw.githubusercontent.com/owner/repo/main/SKILL.md').singleFile, true);
  assert.throws(() => skillSource('https://example.com/SKILL.md'), /SKILL_LINK/);
  assert.throws(() => skillSource(url + '%2fescape'), /SKILL_LINK/);
});

test('skill import installs supporting files and preserves an existing skill', async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-skill-test-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  assert.deepEqual(await listSkills(home), []);
  assert.equal(await importSkill(home, url, github(files)), 'example');
  assert.deepEqual(await listSkills(home), ['example']);
  assert.equal(await readFile(path.join(home, 'skills', 'example', 'references', 'guide.md'), 'utf8'), 'reference');
  await assert.rejects(importSkill(home, url, github(files)), /SKILL_EXISTS/);
});

test('failed imports leave no partial skill and reject symbolic links', async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-skill-test-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  await assert.rejects(importSkill(home, url, github(files, true)), /SKILL_DOWNLOAD/);
  assert.deepEqual(await readdir(home), ['skills']);
  assert.deepEqual(await listSkills(home), []);
  await assert.rejects(importSkill(home, url, github([files[0], { ...files[1], mode: '120000' }])), /SKILL_FORMAT/);
});

test('repository skills can be copied to a separate Codex home', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'codex-repo-skills-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repository = path.join(root, 'project');
  const source = path.join(repository, '.agents', 'skills', 'example');
  const home = path.join(root, 'codex');
  await mkdir(path.join(source, 'references'), { recursive: true });
  await mkdir(home);
  await writeFile(path.join(source, 'SKILL.md'), content[0]);
  await writeFile(path.join(source, 'references', 'guide.md'), content[1]);
  assert.deepEqual(await listSkills(repository, true), ['example']);
  assert.equal(await importRepositorySkill(home, repository, 'example'), 'example');
  assert.deepEqual(await listSkills(home), ['example']);
  assert.equal(await readFile(path.join(home, 'skills', 'example', 'references', 'guide.md'), 'utf8'), 'reference');
  await assert.rejects(importRepositorySkill(home, repository, '../example'), /SKILL_FORMAT/);
  await assert.rejects(importRepositorySkill(home, repository, 'example'), /SKILL_EXISTS/);
});

test('bulk skill import upgrades newer versions and keeps equal, older, and unknown versions', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'codex-bulk-skills-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repository = path.join(root, 'project');
  const home = path.join(root, 'codex');
  const source = path.join(repository, '.agents', 'skills');
  const installed = path.join(home, 'skills');
  async function writeSkill(dir, name, version) {
    const folder = path.join(dir, name);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'SKILL.md'), version ? `---\nversion: "${version}"\n---\n` : 'No declared version');
  }
  await writeSkill(source, 'new', '1.0.0');
  await writeSkill(source, 'upgrade', '1.10.0');
  await writeSkill(source, 'older', '1.2.0');
  await writeSkill(source, 'equal', '2.0');
  await writeSkill(source, 'unknown', null);
  await writeSkill(source, 'broken', '1.0.0');
  await mkdir(path.join(source, 'broken', ...Array.from({ length: 21 }, () => 'a')), { recursive: true });
  await writeSkill(installed, 'upgrade', '1.2.0');
  await writeSkill(installed, 'older', '1.10.0');
  await writeSkill(installed, 'equal', '2.0.0');
  await writeSkill(installed, 'unknown', '1.0.0');
  assert.deepEqual(await importRepositorySkills(home, repository), { imported: 2, skipped: 3, failed: ['broken'] });
  assert.match(await readFile(path.join(installed, 'upgrade', 'SKILL.md'), 'utf8'), /1\.10\.0/);
  assert.match(await readFile(path.join(installed, 'older', 'SKILL.md'), 'utf8'), /1\.10\.0/);
  assert.match(await readFile(path.join(installed, 'equal', 'SKILL.md'), 'utf8'), /2\.0\.0/);
  assert.deepEqual(await listSkills(home), ['equal', 'new', 'older', 'unknown', 'upgrade']);
});
