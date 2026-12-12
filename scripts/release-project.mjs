import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const versionPattern = /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/u;

function stableVersion(value) {
  if (typeof value !== 'string' || !versionPattern.test(value)) {
    throw new Error('Use a stable SemVer version without a prefix, for example 0.1.0.');
  }
  return value;
}

export async function validateProject(root = projectRoot) {
  const [pkg, lock, manifest, versions] = await Promise.all(
    ['package.json', 'package-lock.json', 'manifest.json', 'versions.json'].map(async (name) =>
      JSON.parse(await readFile(resolve(root, name), 'utf8')),
    ),
  );
  const version = stableVersion(pkg.version);
  const lockedPackage = lock.packages?.[''];
  const minimum = stableVersion(manifest.minAppVersion);
  if (
    [pkg.name, lock.name, lockedPackage?.name, manifest.id].some((name) => name !== 'virtual-table')
  ) {
    throw new Error('The package and manifest must identify virtual-table.');
  }
  if ([manifest.version, lock.version, lockedPackage.version].some((value) => value !== version)) {
    throw new Error('package.json, package-lock.json, and manifest.json versions must match.');
  }
  if (pkg.license !== 'GPL-3.0-only' || lockedPackage.license !== pkg.license) {
    throw new Error('Package and lockfile licenses must be GPL-3.0-only.');
  }
  const license = await readFile(resolve(root, 'LICENSE'), 'utf8');
  if (!license.trim()) throw new Error('LICENSE must contain the project license text.');
  if (versions === null || typeof versions !== 'object' || Array.isArray(versions)) {
    throw new Error('versions.json must contain a version-to-compatibility mapping.');
  }
  if (versions[version] !== minimum) {
    throw new Error('versions.json must map the current version to minAppVersion.');
  }
  for (const [released, compatibility] of Object.entries(versions)) {
    stableVersion(released);
    stableVersion(compatibility);
  }
  return version;
}

function releaseNotes(changelog, version) {
  const headings = [...changelog.matchAll(/^##[ \t]+([^\r\n]+)\r?$/gmu)];
  const versionHeading = /^\[([^\]]+)\](?:[ \t]+-[ \t]+\d{4}-\d{2}-\d{2})?[ \t]*$/u;
  const matches = headings.flatMap((heading, index) =>
    versionHeading.exec(heading[1])?.[1] === version ? [index] : [],
  );
  if (matches.length === 0)
    throw new Error('CHANGELOG.md has no release section for ' + version + '.');
  if (matches.length > 1)
    throw new Error('CHANGELOG.md has duplicate release sections for ' + version + '.');
  const index = matches[0];
  const heading = headings[index];
  const notes = changelog
    .slice(heading.index + heading[0].length, headings[index + 1]?.index)
    .trim();
  if (!notes) throw new Error('CHANGELOG.md has no release notes for ' + version + '.');
  return notes + '\n';
}

export async function checkRelease(root, tag) {
  const version = await validateProject(root);
  if (stableVersion(tag) !== version) {
    throw new Error('The release tag must exactly match manifest.version.');
  }
  return releaseNotes(await readFile(resolve(root, 'CHANGELOG.md'), 'utf8'), tag);
}

async function main(args) {
  const [command, tag, output] = args;
  if (command === 'validate' && args.length === 1) {
    console.log('Project metadata is consistent: ' + (await validateProject()));
    return;
  }
  if (command === 'check' && args.length === 2) {
    await checkRelease(projectRoot, tag);
    console.log('Release metadata and notes match ' + tag + '.');
    return;
  }
  if (command === 'notes' && args.length === 3) {
    const notes = await checkRelease(projectRoot, tag);
    await writeFile(resolve(output), notes);
    return;
  }
  throw new Error('Usage: release-project.mjs validate | check <tag> | notes <tag> <output-file>');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
