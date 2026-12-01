import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const VENUE = /^@1inch\//;

/** Every bare package the module graph of `entry` imports, following relative imports in dist. */
function packagesReachedFrom(entry) {
  const seen = new Set();
  const packages = new Map();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    for (const [, spec] of source.matchAll(/(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]/g)) {
      if (spec.startsWith('.')) visit(resolve(dirname(file), spec));
      else packages.set(spec, file);
    }
  };
  visit(resolve(dist, entry));
  return packages;
}

test('core entry reaches no venue SDK', () => {
  const reached = packagesReachedFrom('core.js');
  const venue = [...reached].filter(([spec]) => VENUE.test(spec));
  assert.deepEqual(venue, [], `core imports a venue SDK: ${venue.map(([s, f]) => `${s} (${f})`).join(', ')}`);
});

test('engine entry still exposes the legacy venue builders', () => {
  const reached = packagesReachedFrom('engine.js');
  assert.ok([...reached.keys()].some((spec) => VENUE.test(spec)), 'engine should still re-export the 1inch builders');
});

test('core exports what the apps need for reads, claims and votes', async () => {
  const core = await import(resolve(dist, 'core.js'));
  for (const name of ['createEngineReadClient', 'rpcList', 'readEngine', 'readSquads', 'readPositionsOf', 'readSquadMeta', 'buildClaimTransaction', 'readVote', 'voteTransactions', 'readActivity']) {
    assert.equal(typeof core[name] === 'function' || typeof core[name] === 'object', true, `core is missing ${name}`);
  }
  for (const name of ['buildTradeTransaction', 'buildUniswapTrade', 'buildAquaSell', 'quoteByAmount']) {
    assert.equal(core[name], undefined, `core must not export the venue builder ${name}`);
  }
});
