import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const pins = read('dependency-pins.json');
execFileSync('git', ['ls-files', '--error-unmatch', pins.sdkPatch], { cwd: root, encoding: 'utf8' });
for (const [path, sha] of Object.entries(pins.git)) {
  const actual = execFileSync('git', ['-C', join(root, path), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  assert.equal(actual, sha, `Wrong source revision: ${path}; run git submodule update --init --recursive`);
  const dirty = execFileSync('git', ['-C', join(root, path), 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim();
  assert.equal(dirty, '', `Modified pinned source: ${path}`);
}
for (const [path, dependencies] of Object.entries(pins.npm)) {
  const pkg = read(path);
  for (const [name, version] of Object.entries(dependencies)) {
    assert.equal(pkg.dependencies?.[name] ?? pkg.devDependencies?.[name], version, `Wrong declared version: ${name}`);
    const installed = read(join(dirname(path), 'node_modules', name, 'package.json'));
    assert.equal(installed.version, version, `Wrong installed version: ${name}`);
  }
}
for (const path of ['package.json', ...readdirSync(join(root, 'packages')).map((p) => `packages/${p}/package.json`)]) {
  const pkg = read(path);
  for (const field of ['dependencies', 'devDependencies']) {
    for (const [name, version] of Object.entries(pkg[field] ?? {})) {
      assert.ok(version === 'workspace:*' || /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version), `Unpinned ${name} in ${path}`);
    }
  }
}
const config = readFileSync(join(root, 'packages/contracts/foundry.toml'), 'utf8');
for (const expected of [`solc_version = "${pins.solidity.compiler}"`, `evm_version = "${pins.solidity.evm}"`,
  `optimizer_runs = ${pins.solidity.optimizerRuns}`, 'optimizer = true', 'via_ir = true', 'yul = true', 'stackAllocation = true', `optimizerSteps = "${pins.solidity.optimizerSteps}"`]) {
  assert.ok(config.includes(expected), `Missing compiler setting: ${expected}`);
}
const remappings = readFileSync(join(root, 'packages/contracts/remappings.txt'), 'utf8');
for (const expected of ['@1inch/aqua/=lib/aqua/', '@1inch/solidity-utils/=lib/solidity-utils/',
  '@openzeppelin/contracts/=node_modules/@openzeppelin/contracts/', 'swap-vm/=lib/swap-vm/', 'forge-std/=lib/forge-std/src/']) {
  assert.ok(remappings.split(/\r?\n/).includes(expected), `Missing remapping: ${expected}`);
}

const sdk = readFileSync(join(root, 'packages/protocol-client/node_modules/@1inch/swap-vm-sdk/dist/index.mjs'), 'utf8');
assert.ok(sdk.includes('"@1inch/byte-utils/dist/constants.js"'), 'Missing reviewed SwapVM SDK ESM patch');
assert.ok(!sdk.includes('"@1inch/byte-utils/dist/constants"'), 'Extensionless upstream SDK import remains');

assert.equal(readFileSync(join(root, '.nvmrc'), 'utf8').trim(), pins.tools.node);
assert.equal(read('package.json').packageManager, `pnpm@${pins.tools.pnpm}`);
const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
assert.ok(workflow.includes(`node-version: ${pins.tools.node}`));
assert.ok(workflow.includes(`version: v${pins.tools.foundry}`));
console.log('Compatibility pins verified: source commits, installed SDKs, Solidity dependencies, compiler and remappings.');
