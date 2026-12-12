import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkRelease, validateProject } from '../scripts/release-project.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'virtual-table-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const pkg = { name: 'virtual-table', version: '0.1.0', license: 'GPL-3.0-only' };
  const manifest = { id: 'virtual-table', version: '0.1.0', minAppVersion: '1.14.4' };
  const lock = { name: pkg.name, version: pkg.version, packages: { '': { ...pkg } } };
  const files = {
    'package.json': JSON.stringify(pkg),
    'package-lock.json': JSON.stringify(lock),
    'manifest.json': JSON.stringify(manifest),
    'versions.json': JSON.stringify({ '0.1.0': '1.14.4' }),
    'CHANGELOG.md': [
      '# Changelog',
      '## [Unreleased]',
      '- Later.',
      '## [0.1.0] - 2026-12-12',
      '### Added',
      '- Interactive tables.',
      '## [0.0.1]',
      '- Older.',
    ].join('\n\n'),
    LICENSE: await readFile(new URL('../LICENSE', import.meta.url), 'utf8'),
  };
  await Promise.all(
    Object.entries(files).map(([name, contents]) => writeFile(join(root, name), contents)),
  );
  return root;
}

test('validates project metadata and extracts only the requested release notes', async (t) => {
  const root = await fixture(t);
  assert.equal(await validateProject(root), '0.1.0');
  assert.equal(await checkRelease(root, '0.1.0'), '### Added\n\n- Interactive tables.\n');
});

test('rejects a stale lockfile, incompatible version mapping, or invalid license', async (t) => {
  const root = await fixture(t);
  const path = join(root, 'package-lock.json');
  const lock = JSON.parse(await readFile(path, 'utf8'));
  lock.packages[''].version = '0.0.1';
  await writeFile(path, JSON.stringify(lock));
  await assert.rejects(validateProject(root), /versions must match/u);
  lock.packages[''].version = '0.1.0';
  await writeFile(path, JSON.stringify(lock));

  const versions = join(root, 'versions.json');
  await writeFile(versions, JSON.stringify({ '0.1.0': '1.14.5' }));
  await assert.rejects(validateProject(root), /map the current version/u);
  await writeFile(versions, JSON.stringify({ '0.1.0': '1.14.4' }));

  lock.packages[''].license = 'MIT';
  await writeFile(path, JSON.stringify(lock));
  await assert.rejects(validateProject(root), /must be GPL-3.0-only/u);
});

test('rejects a mismatched or non-stable release tag', async (t) => {
  const root = await fixture(t);
  await assert.rejects(checkRelease(root, '0.2.0'), /must exactly match/u);
  for (const tag of ['v0.1.0', '0.1.0-beta.1', '00.1.0']) {
    await assert.rejects(checkRelease(root, tag), /stable SemVer/u);
  }
});

test('rejects missing, empty, and duplicate release notes sections', async (t) => {
  const root = await fixture(t);
  const path = join(root, 'CHANGELOG.md');
  await writeFile(path, '# Changelog\n\n## [Unreleased]\n\n- Later.\n');
  await assert.rejects(checkRelease(root, '0.1.0'), /no release section/u);
  await writeFile(path, '# Changelog\n\n## [0.1.0]\n\n## [0.0.1]\n\n- Older.\n');
  await assert.rejects(checkRelease(root, '0.1.0'), /no release notes/u);
  await writeFile(path, '## [0.1.0]\n\n- First.\n\n## [0.1.0] - 2026-12-12\n\n- Second.\n');
  await assert.rejects(checkRelease(root, '0.1.0'), /duplicate release sections/u);
});
