import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import b from '../../../language/node_modules/binaryen/index.js';
import {instantiateBrowser} from '../browser-host.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pengu-extraction-'));
const run = (command, args) => execFileSync(command, args, {cwd: tmp, encoding: 'utf8'});
const read = file => fs.readFileSync(path.join(tmp, file));
const wasm = b.parseText(`(module
  (type $op (func (param i32) (result i32)))
  (import "host" "scale" (func $scale (type $op)))
  (memory (export "memory") 1)
  (table (export "originalTable") 2 2 funcref)
  (elem (i32.const 0) $scale $recursive)
  (global $last (mut i32) (i32.const 0))
  (func $work (export "work") (type $op) (param $x i32) (result i32)
    (global.set $last (call_indirect (type $op) (local.get $x) (i32.const 0)))
    (i32.store (i32.const 20) (global.get $last))
    (global.get $last))
  (func $go (export "go") (param i32) (result i32)
    (call $work (i32.load (local.get 0))))
  (func $start (drop (call $work (i32.const 7))))
  (func $recursive (export "recursive") (param i32) (result i32)
    (if (result i32) (local.get 0)
      (then (i32.add (local.get 0) (call $recursive (i32.sub (local.get 0) (i32.const 1)))))
      (else (i32.const 0))))
  (func (export "outside") (param i32) (result i32) (call $recursive (local.get 0)))
  (func (export "inside") (param i32) (result i32) (call $recursive (local.get 0)))
  (func (export "byTable") (param i32) (result i32)
    (call_indirect (type $op) (local.get 0) (i32.const 1)))
  (start $start))`);
try {
  assert(wasm.validate());
  const original = wasm.emitBinary();
  fs.writeFileSync(path.join(tmp, '0.wasm'), original);
  const manifest = path.join(root, 'extract/Cargo.toml');
  run('cargo', ['run', '--locked', '--release', '--manifest-path', manifest, '--', '0.wasm', '.', '2', '1']);
  run(process.execPath, [path.join(root, 'splice.mjs'), 'subset.wasm', '--all']);
  run(path.resolve(root, '../../bin/pengu'), ['wasm', 'spliced.pg', 'pengu.wasm']);
  const imports = {host: {scale: x => Math.imul(x, 13)}};
  const baseline = new WebAssembly.Instance(new WebAssembly.Module(original), imports).exports;
  const {instance, counts} = await instantiateBrowser(read('spliced.wasm'), read('pengu.wasm'),
    JSON.parse(read('spliced.json')), imports, undefined, new WebAssembly.Module(read('client.wasm')));
  const candidate = instance.exports;
  assert.deepEqual(new Uint8Array(candidate.memory.buffer), new Uint8Array(baseline.memory.buffer));
  for (const [name, x] of [['go',20], ['work',1234], ['go',20]]) {
    assert.equal(candidate[name](x), baseline[name](x));
    assert.deepEqual(new Uint8Array(candidate.memory.buffer), new Uint8Array(baseline.memory.buffer));
  }
  assert.throws(() => candidate.go(65535), WebAssembly.RuntimeError);
  assert.deepEqual(Object.values(counts).sort((a,b) => a-b), [3,4]);
  console.log('Selected original bodies, reversed slot order, start, shared memory, globals, indirect call and bounds verified.');

  // Use the same compiled sidecar for both linkage modes. The selected
  // caller reaches the extra trampoline, the original table keeps its entry.
  const extract = (dir, ...options) => run('cargo', ['run', '--locked', '--release',
    '--manifest-path', manifest, '--', '0.wasm', dir, ...options, '7', '6', '4']);
  extract('all');
  fs.writeFileSync(path.join(tmp, 'shared.ids'), '4\n');
  extract('.', '--shared-ids', 'shared.ids');
  assert.deepEqual(read('subset.wasm'), read('all/subset.wasm'));
  run(process.execPath, [path.join(root, 'splice.mjs'), 'subset.wasm', '--all']);
  run(path.resolve(root, '../../bin/pengu'), ['wasm', 'spliced.pg', 'pengu.wasm']);
  const linked = await instantiateBrowser(read('spliced.wasm'), read('pengu.wasm'),
    JSON.parse(read('spliced.json')), imports, undefined, new WebAssembly.Module(read('client.wasm')));
  const ex = linked.instance.exports;
  assert.equal(ex.originalTable.length, 2);
  assert.equal(ex.originalTable.get(1), ex.recursive);
  assert.notEqual(ex.__pengu_f4, ex.recursive);
  assert.equal(ex.__pengu_dispatch.length, 3);
  for (const name of ['outside', 'recursive']) assert.equal(ex[name](6), baseline[name](6));
  assert.deepEqual(Object.values(linked.counts), [0, 0, 0]);
  assert.equal(ex.inside(6), baseline.inside(6));
  assert.deepEqual(Object.values(linked.counts), [7, 1, 0]);
  assert.equal(ex.byTable(6), baseline.byTable(6));
  assert.deepEqual(Object.values(linked.counts), [7, 1, 1]);
  for (const [ids, error] of [['4 4', /duplicate shared/], ['5', /not selected/]]) {
    fs.writeFileSync(path.join(tmp, 'invalid.ids'), ids);
    assert.throws(() => extract('invalid', '--shared-ids', 'invalid.ids'), error);
  }
  console.log('Shared direct recursion, retained external callers and original indirect table verified.');
} finally {
  wasm.dispose();
  fs.rmSync(tmp, {recursive: true, force: true});
}
