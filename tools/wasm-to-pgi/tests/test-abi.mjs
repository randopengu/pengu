import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import b from '../../../language/node_modules/binaryen/index.js';
import os from 'node:os';
import host from '../host.cjs';
const base=path.dirname(path.dirname(fileURLToPath(import.meta.url))),dir=fs.mkdtempSync(path.join(os.tmpdir(), 'abi-test-'));process.chdir(dir);
const fields=[8,16,32].flatMap(n=>['s','u'].map(sign=>'(func (export "w'+n+sign+'") (param i32) (result i64) (i64.load'+n+'_'+sign+' (local.get 0)))'));
const wt='(module (type $fn (func (param i64) (result i64))) (memory (export "memory") 1) (table 1 funcref) (elem (i32.const 0) $flip) (global $g (mut i64) (i64.const 0))'+
 '(func $flip (type $fn) (param i64) (result i64) (i64.xor (local.get 0) (i64.const 0xf000feed12345678)))'+
 '(func (export "work") (param i64 i32) (result i64) (local i64) (i64.store (local.get 1) (local.get 0)) (global.set $g (call $flip (i64.load (local.get 1)))) (local.set 2 (call_indirect (type $fn) (global.get $g) (i32.const 0))) (i64.add (local.get 2) (i64.const 7)))'+fields.join('')+')';
const m=b.parseText(wt);m.setFeatures(b.Features.All);assert.ok(m.validate());
const binary=m.emitBinary();fs.writeFileSync('abi.wasm',binary);
execFileSync(process.execPath,[base+'/splice.mjs','abi.wasm',...Array.from({length:m.getNumFunctions()},(_,i)=>String(i))]);
execFileSync(process.env.PENGU||'pengu',['build','spliced.pg','-o','spliced.pgi']);
const native=new WebAssembly.Instance(new WebAssembly.Module(binary)).exports, reports={};
for(const tier of ['--vm','--jit']){
 const {instance,counts}=host.instantiate(dir,tier,process.env.PENGU_NATIVE||'pengu-native'),p=instance.exports;
 const values=[-1n,-(1n<<63n),0x1234567880808080n];let matched=0;
 for(const v of values){
   assert.equal(p.work(v,3),native.work(v,3));matched++;
   for(const n of [8,16,32])for(const suffix of ['s','u']){
     const key='w'+n+suffix;assert.equal(p[key](3),native[key](3));matched++;
   }
 }
 assert.deepEqual(new Uint8Array(p.memory.buffer,0,13),new Uint8Array(native.memory.buffer,0,13));
 assert.throws(()=>p.work(88n,65529),/out of bounds/);
 assert.deepEqual([...new Uint8Array(p.memory.buffer,65529)],Array(7).fill(0));
 reports[tier]={matched,counts,oob:true};console.log(tier,matched);
}
fs.writeFileSync(dir+'/abi-results.json',JSON.stringify(reports,null,1)+'\n');

console.log('Artifacts:',dir);
