// Run the browser bridge with actual Pengu Wasm. No native VM or substitute
// implementations. Compare against the original module on the same JS engine.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import b from '../../../language/node_modules/binaryen/index.js';
import {instantiateBrowser} from '../browser-host.mjs';

const wat = `(module
  (type $op (func (param f64) (result f64)))
  (import "app" "tick" (func $tick (param i32) (result i32)))
  (memory (export "memory") 1 2)
  (global $g (mut f64) (f64.const 0))
  (table 1 funcref) (elem (i32.const 0) $roundTrip)
  (func $roundTrip (type $op) (param f64) (result f64)
    (global.set $g (local.get 0))
    (global.get $g))
  (func (export "bits") (param i64 i32) (result i64)
    (f64.store (i32.const 3) (call_indirect (type $op)
      (f64.reinterpret_i64 (local.get 0)) (local.get 1)))
    (memory.copy (i32.const 6) (i32.const 3) (i32.const 8))
    (i64.load (i32.const 6)))
  (func $sum (export "sum") (param i32) (result i32)
    (if (result i32) (local.get 0)
      (then (i32.add (call $sum (i32.sub (local.get 0) (i32.const 1))) (call $tick (local.get 0))))
      (else (i32.const 0))))
  (func (export "grow") (param i32) (result i32) (memory.grow (local.get 0)))
  (func (export "fill") (param i32)
    (memory.fill (local.get 0) (i32.const 255) (i32.const 8)))
  (func (export "signed") (param i32 i32) (result i64)
    (i32.store16 (local.get 0) (local.get 1))
    (i64.load16_s (local.get 0)))
  (func (export "byte") (param i32 i32) (result i32)
    (i32.store8 (local.get 0) (local.get 1))
    (i32.load8_s (local.get 0)))
  (func (export "offset") (param i32) (result i32)
    (i32.add (local.get 0) (i32.const 17))))`;
const m = b.parseText(wat);
m.setFeatures(b.Features.All);
assert(m.validate());
const bytes = m.emitBinary();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pengu-browser-'));
const file = name => path.join(dir, name);
const splice = fileURLToPath(new URL('../splice.mjs', import.meta.url));
try {
  fs.writeFileSync(file('input.wasm'), bytes);
  execFileSync(process.execPath, [splice, 'input.wasm', '--all'], {cwd: dir});
  execFileSync(process.env.PENGU || 'pengu', ['wasm', 'spliced.pg', 'pengu.wasm'], {cwd: dir});
  const imports = {app: {tick: n => n + 5}};
  const expected = new WebAssembly.Instance(new WebAssembly.Module(bytes), imports).exports;
  const specs = JSON.parse(fs.readFileSync(file('spliced.json')));
  // Force arena growth while the outer recursive frames are suspended.
  const functions = Object.values(specs);
  functions[2].registers += 2048;
  const leaf = functions.at(-1);
  assert.equal(leaf.direct, 'direct_' + leaf.symbol);
  const {instance, counts} = await instantiateBrowser(fs.readFileSync(file('spliced.wasm')),
    fs.readFileSync(file('pengu.wasm')), specs, imports);
  const actual = instance.exports;
  for (const x of [0x7ff0123456789abcn, -(1n << 63n), -1n, 0n])
    assert.equal(actual.bits(x, 0), expected.bits(x, 0));
  assert.throws(() => actual.bits(0n, 1), WebAssembly.RuntimeError);
  for (let i = 0; i < 4; i++) assert.equal(actual.sum(10), expected.sum(10));
  assert.equal(actual.signed(3, 65535), expected.signed(3, 65535));
  for (const delta of [1, 0, 1, -1]) {
    assert.equal(actual.grow(delta), expected.grow(delta));
    assert.equal(actual.signed(131070, 32768), expected.signed(131070, 32768));
    assert.equal(actual.byte(131071, 128), expected.byte(131071, 128));
  }
  for (const ex of [actual, expected]) {
    assert.throws(() => ex.signed(131071, 0), WebAssembly.RuntimeError);
    assert.throws(() => ex.byte(-1, 0), WebAssembly.RuntimeError);
    for (const i of [-1, 0, 2147483647]) assert.equal(ex.offset(i), (i + 17) | 0);
  }
  for (const ex of [actual, expected]) {
    ex.fill(131064);
    assert.throws(() => ex.fill(131065), WebAssembly.RuntimeError);
  }
  assert.deepEqual(new Uint8Array(actual.memory.buffer), new Uint8Array(expected.memory.buffer));
  assert.deepEqual(Object.values(counts), [4, 5, 44, 4, 2, 6, 5, 3]);
  console.log('Browser bridge matches WebAssembly', counts);

  // The previous frame ABI remains usable with the same generated module.
  delete leaf.direct;
  const fallback = await instantiateBrowser(fs.readFileSync(file('spliced.wasm')),
    fs.readFileSync(file('pengu.wasm')), specs, imports);
  assert.equal(fallback.instance.exports.offset(-9), expected.offset(-9));
  assert.equal(fallback.counts[leaf.symbol], 1);

  // Exercise the large-client layout separately. The client keeps its own
  // memory and original imports, and start must run only after table setup.
  const client = b.parseText(`(module
    (type $op (func (param i32) (result i32)))
    (import "app" "tick" (func $tick (type $op)))
    (export "tick" (func $tick))
    (table (export "__pengu_dispatch") 1 funcref)
    (memory (export "memory") 1)
    (func $body (export "body") (param i32) (result i32)
      (call_indirect (type $op) (local.get 0) (i32.const 0)))
    (func (export "__pengu_start") (drop (call $body (i32.const 14)))))`);
  const sidecar = b.parseText(`(module
    (import "client" "tick" (func $tick (param i32) (result i32)))
    (import "client" "memory" (memory 1))
    (func (export "__pengu_body_0") (param i32) (result i32)
      (i32.store (i32.const 0) (call $tick (local.get 0)))
      (i32.load (i32.const 0))))`);
  assert(client.validate() && sidecar.validate());
  fs.writeFileSync(file('sidecar.wasm'), sidecar.emitBinary());
  execFileSync(process.execPath, [splice, 'sidecar.wasm', '--all'], {cwd: dir});
  execFileSync(process.env.PENGU || 'pengu', ['wasm', 'spliced.pg', 'pengu.wasm'], {cwd: dir});
  const bridged = await instantiateBrowser(fs.readFileSync(file('spliced.wasm')),
    fs.readFileSync(file('pengu.wasm')), JSON.parse(fs.readFileSync(file('spliced.json'))), imports,
    undefined, new WebAssembly.Module(client.emitBinary()));
  const ex = bridged.instance.exports;
  assert.equal(new Int32Array(ex.memory.buffer)[0], 19);
  assert.equal(ex.body(22), 27);
  assert.equal(new Int32Array(ex.memory.buffer)[0], 27);
  assert.equal(bridged.counts.f1, 2);
  console.log('Client dispatch and deferred start match', bridged.counts);

  // Opt in with --browser. Chrome rejects synchronous WebAssembly.Instance
  // above 8 MiB on the main thread even for an already compiled Module.
  if (process.argv.includes('--browser')) {
    // Append an empty-name custom section (id 0, ULEB128 size 8 MiB).
    const padding = Buffer.alloc(8 * 1024 * 1024);
    fs.writeFileSync(file('client.wasm'), Buffer.concat([
      client.emitBinary(), Buffer.from([0, 0x80, 0x80, 0x80, 4]), padding
    ]));
    const {chromium} = await import('../../../language/node_modules/playwright/index.mjs');
    const browser = await chromium.launch({channel: process.env.PENGU_CHROME_CHANNEL || 'chrome'});
    try {
      const page = await browser.newPage();
      const sdk = fileURLToPath(new URL('../../../', import.meta.url));
      const assets = new Map([
        ...['tools/wasm-to-pgi/browser-host.mjs', 'platform/abi.mjs', 'platform/web/loader.mjs']
          .map(name => ['/' + name, path.join(sdk, name)]),
        ...['spliced.wasm', 'spliced.json', 'pengu.wasm', 'client.wasm'].map(name => ['/' + name, file(name)])
      ]);
      await page.route('**/*', route => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === '/') return route.fulfill({body: '<!doctype html>', contentType: 'text/html'});
        if (!assets.has(pathname)) return route.abort();
        return route.fulfill({path: assets.get(pathname)});
      });
      await page.goto('http://localhost/');
      const result = await page.evaluate(async () => {
        const {instantiateBrowser} = await import('/tools/wasm-to-pgi/browser-host.mjs');
        const compile = url => WebAssembly.compileStreaming(fetch(url));
        const {instance, counts} = await instantiateBrowser(await compile('/spliced.wasm'),
          await compile('/pengu.wasm'), await (await fetch('/spliced.json')).json(),
          {app: {tick: n => n + 5}}, undefined, await compile('/client.wasm'));
        const ex = instance.exports;
        return [new Int32Array(ex.memory.buffer)[0], ex.body(22), counts.f1];
      });
      assert.deepEqual(result, [19, 27, 2]);
      console.log('Chrome loaded a client above the synchronous size limit');
    } finally { await browser.close(); }
  }
} finally {
  fs.rmSync(dir, {recursive: true, force: true});
}
