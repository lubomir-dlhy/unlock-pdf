// Run from the repo root: node scripts/benchmark-screen.cjs [d6d908d]
// Optional baseline is a trusted local revision with an eager screen import.
// Measures Node module evaluation only, excluding transpilation and rendering.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

function sample(screen) {
  const load = Module._load;
  Module._load = function (id, ...args) {
    if (/^(expo-|react-native)/.test(id)) return { StyleSheet: { create: x => x } };
    return load.call(this, id, ...args);
  };
  require('react');
  require('react/jsx-runtime');
  const fromScreen = Module.createRequire(screen);
  const initial = Object.keys(require.cache).length;
  const start = performance.now();
  require(screen);
  const ms = performance.now() - start;
  const cached = Object.keys(require.cache);
  const modules = cached.length - initial;
  const pdfModules = cached.filter(file => file.includes('/@cantoo/')).length;
  const loaded = !!require.cache[fromScreen.resolve('../lib/unlock-pdf')];
  const first = performance.now();
  const dependency = fromScreen('../lib/unlock-pdf');
  const loadMs = performance.now() - first;
  assert.equal(typeof dependency.unlockPdf, 'function');
  console.log(JSON.stringify({ ms, modules, pdfModules, loaded, loadMs }));
}

function benchmark(revision) {
  const ts = require('typescript');
  const dir = fs.mkdtempSync(path.resolve('.screen-'));
  try {
    for (const fileName of ['src/app/index.tsx', 'src/lib/unlock-pdf.ts']) {
      const source = revision
        ? execFileSync('git', ['show', revision + ':' + fileName], { encoding: 'utf8' })
        : fs.readFileSync(fileName, 'utf8');
      const output = ts.transpileModule(source, {
        fileName,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      });
      const file = path.join(dir, fileName.replace(/\.tsx?$/, '.js'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, output.outputText);
    }
    const screen = path.join(dir, 'src/app/index.js');
    const samples = Array.from({ length: 11 }, () =>
      JSON.parse(execFileSync(process.execPath, [process.argv[1], '--sample', screen], { encoding: 'utf8' })),
    );
    for (const result of samples) {
      assert.equal(result.loaded, Boolean(revision));
      if (!revision) assert.equal(result.pdfModules, 0);
    }
    const median = key => samples.map(s => s[key]).sort((a, b) => a - b)[5];
    console.log(revision || 'working tree', {
      screenMedianMs: median('ms').toFixed(2),
      medianModules: median('modules'),
      medianPdfModules: median('pdfModules'),
      subsequentRequireMedianMs: median('loadMs').toFixed(2),
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--sample') {
  sample(process.argv[3]);
} else {
  if (process.argv[2]) benchmark(process.argv[2]);
  benchmark();
}
