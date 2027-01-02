// Node 24+: node --experimental-test-module-mocks scripts/benchmark-output-file.mjs
import assert from 'node:assert/strict';
import { mock } from 'node:test';

const files = new Set();
let probes = 0;
let lastProbe;
class File {
  constructor(directory, name) {
    assert.equal(directory, 'cache');
    this.name = name;
  }
  get exists() {
    probes++;
    lastProbe = this;
    return files.has(this.name);
  }
  create() {
    assert.ok(!files.has(this.name), 'would overwrite an existing file');
    files.add(this.name);
  }
}

mock.module('expo-file-system', { namedExports: { File, Paths: { cache: 'cache' } } });
const { uniqueOutputFile } = await import('../src/lib/output-file.ts');

function name(base, n) {
  return `${base} (unlocked${n === 1 ? '' : ' ' + n}).pdf`;
}

function save(base, n) {
  const start = probes;
  const file = uniqueOutputFile(base);
  assert.equal(file.name, name(base, n));
  assert.equal(lastProbe, file);
  file.create();
  return probes - start;
}

for (const count of [10, 100, 1000, 10000]) {
  files.clear();
  probes = 0;
  for (let i = 1; i <= count; i++) save('sample', i);
  const total = probes;
  const next = save('sample', count + 1);
  // The original scan always started at 1, probing 1 + ... + count names.
  const scanTotal = count * (count + 1) / 2;
  console.log({ count, scanTotal, total, scanNext: count + 1, next });
  assert.equal(total, 3 * count - 3);
  assert.equal(next, 3);
}

// Cache eviction must make the unsuffixed name immediately reusable.
files.delete(name('sample', 1));
assert.equal(save('sample', 1), 1);
files.clear();
for (let i = 1; i <= 5; i++) save('sample', i);

// A live hint skips earlier gaps, but a change of base resets it.
files.delete(name('sample', 2));
save('sample', 6);
save('other', 1);
save('sample', 2);

// If the hinted copy disappears, restart from the first numbered name.
save('sample', 7);
files.delete(name('sample', 7));
files.delete(name('sample', 3));
save('sample', 3);

// A different writer may have taken the next name. Never overwrite it.
files.add(name('sample', 7));
save('sample', 8);
files.clear();
assert.equal(save('sample', 1), 1);
console.log('Allocation checks passed');
