// Optional argument: original extracted sidecar. Copy only the measured
// expressions into a standalone Wasm reference so no client imports run.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import b from '../../../language/node_modules/binaryen/index.js';
import {loadPenguModule} from '../../../platform/web/loader.mjs';
import {memory} from '../../../platform/abi.mjs';

const fixture = b.parseText(`(module
  (memory 1)
  (func (param i32 i32) (result i32)
    (i32.add (local.get 0) (i32.sub (local.get 1) (i32.const -8))))
  (func (param i32) (result i32)
    (i32.mul (i32.const -2147483648) (local.get 0)))
  (func (param i32 i32) (result i32)
    (i32.shr_u (i32.xor (local.get 0) (i32.const -1)) (local.get 1)))
  (func (param i32 i32) (result i32)
    (i32.shr_s (i32.shl (local.get 0) (local.get 1)) (i32.const 5)))
  (func (return))
  (func (param i32))
  (func (param i32) (result i32) (i32.load (local.get 0)))
  (func (param f32) (result f32) (local.get 0))
  (func (result i32) (i32.div_s (i32.const 1) (i32.const 0)))
  (func (unreachable))
  (func (result i64) (i64.const 0))
  (func (param i32) (result i32)
    (if (result i32) (local.get 0) (then (i32.const 2)) (else (i32.const 0)))))`);
const real = process.argv[2];
const input = real ? fs.readFileSync(real) : fixture.emitBinary();
const source = b.readBinary(input);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pengu-direct-'));
const file = n => path.join(root,n);
const splice = fileURLToPath(new URL('../splice.mjs',import.meta.url));
const corpus = [0,1,-1,31,32,33,-32,2147483647,-2147483648];
for (let x=173, i=0; i<1024; i++) corpus.push(x=(Math.imul(x,1664525)+1013904223)|0);
function bench(fn) {
  let checksum=0;
  const times=[];
  for(let k=0;k<7;k++){
    const start=performance.now();
    for(let i=0;i<100000;i++) checksum=(checksum+ (fn(i,i+7)|0))|0;
    if(k>1)times.push(10*(performance.now()-start));
  }
  return {checksum,ns:times.sort((a,b)=>a-b)[2]};
}
try {
  fs.writeFileSync(file('input.wasm'),input);
  const eligible = real ? null : [0,1,2,3,4,5];
  for(const keys of real ? [['--all']] : [['--all'],eligible.map(String)]){
    execFileSync(process.execPath,[splice,'input.wasm',...keys],{cwd:root});
    execFileSync(process.env.PENGU||'pengu',['wasm','spliced.pg','pengu.wasm'],{cwd:root});
    const specs=Object.values(JSON.parse(fs.readFileSync(file('spliced.json'))));
    const leaves=specs.filter(x=>x.direct);
    if(eligible)assert.deepEqual(leaves.map(x=>x.index),eligible);
    assert(leaves.length);
    const bytes=fs.readFileSync(file('pengu.wasm'));
    const compiled=b.readBinary(bytes);
    const runtime=await loadPenguModule(bytes);
    const api=runtime.exports, arena=memory(()=>api);
    const reference=new b.Module();
    for(const f of leaves){
      assert.equal(f.direct,'direct_'+f.symbol);
      assert.equal(f.events.length,0);
      const original=b.getFunctionInfo(source.getFunctionByIndex(f.index));
      const emitted=b.getFunctionInfo(compiled.getFunction(b.getExportInfo(compiled.getExport(f.direct)).value));
      assert.deepEqual([emitted.params,emitted.results],[original.params,original.results]);
      reference.addFunction(f.symbol,original.params,original.results,original.vars,reference.copyExpression(original.body));
      reference.addFunctionExport(f.symbol,f.symbol);
    }
    assert(reference.validate());
    const original=new WebAssembly.Instance(new WebAssembly.Module(reference.emitBinary())).exports;
    for(const f of leaves){
      let p=arena.allocate(f.registers);
      function frame(...args){
        const s=arena.view(p);
        s.fill(0);
        for(let i=0;i<f.params;i++)s[f.paramSlots[i]]=args[i];
        p=api[f.symbol](p);
        const result=arena.view(p);
        if(result[1]!==-1)throw Error('unexpected event');
        return f.result ? result[2] : undefined;
      }
      const direct=api[f.direct];
      for(let i=0;i<corpus.length;i++){
        const args=f.paramSlots.map((_,j)=>corpus[(i+j)%corpus.length]);
        const expected=original[f.symbol](...args);
        assert.equal(frame(...args),expected,f.symbol);
        assert.equal(direct(...args),expected,f.direct);
      }
      if(real){
        const slow=bench(frame),fast=bench(direct);
        assert.equal(fast.checksum,slow.checksum);
        console.log(f.symbol,'frame ns',slow.ns.toFixed(1),'direct ns',fast.ns.toFixed(1),'ratio',(slow.ns/fast.ns).toFixed(2));
      }
    }
    console.log('frame + direct matched Wasm',leaves.length*corpus.length);
    runtime.dispose();
    reference.dispose();
    compiled.dispose();
  }
} finally {
  fs.rmSync(root,{recursive:true,force:true});
}
