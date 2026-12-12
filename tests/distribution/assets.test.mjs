import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

test('the three install files include the complete license and link to the tagged source', async () => {
  const [manifest, metadata, license] = await Promise.all(
    ['manifest.json', 'package.json', 'LICENSE'].map((path) =>
      readFile(new URL(path, root), 'utf8'),
    ),
  );
  const { id, version } = JSON.parse(manifest);
  const { repository } = JSON.parse(metadata);
  const files = new URL(`dist/${id}/`, root);
  const [script, builtManifest, styles] = await Promise.all(
    ['main.js', 'manifest.json', 'styles.css'].map((path) =>
      readFile(new URL(path, files), 'utf8'),
    ),
  );
  const taggedSource = `${repository.url.replace(/\.git$/, '')}/tree/${version}`;

  assert.equal(builtManifest, manifest);
  assert.ok(styles.trim());
  assert.equal(
    script.split(license).length - 1,
    1,
    'Bundle must contain the complete license once',
  );
  assert.ok(script.includes(taggedSource), 'Bundle must link to the corresponding source tag');
});
