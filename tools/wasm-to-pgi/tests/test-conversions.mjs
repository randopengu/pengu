import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import binaryen from '../../../language/node_modules/binaryen/index.js';

const tools = fileURLToPath(new URL('../', import.meta.url));
const sdk = path.resolve(tools, '../..');
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'pengu-conversions-'));
const runner = path.join(sdk, 'bin/pengu');
function run(args) {
  return execFileSync(runner, args, {cwd, encoding:'utf8'});
}
function wasm(expr, input, result) {
  const mod = binaryen.parseText(`(module (func (export "op") (param ${input}) (result ${result}) ${expr}))`);
  try { return new WebAssembly.Instance(new WebAssembly.Module(mod.emitBinary())).exports.op; }
  finally { mod.dispose(); }
}
function bits(number) {
  const v = new DataView(new ArrayBuffer(8));
  v.setFloat64(0, number, true);
  return v.getBigUint64(0, true);
}
function words(values) {
  return values.flatMap(n=>[Number(BigInt.asIntN(32,n)),Number(BigInt.asIntN(32,n>>32n))]);
}
function check(name,input,flags,expected) {
  for(const tier of ['--vm','--jit']) {
    const args = JSON.stringify([words(input),...flags]);
    assert.deepEqual(JSON.parse(run(['run','check.pgi',name,tier,'--args',args])),expected);
  }
}
try {
  fs.copyFileSync(path.join(tools,'_conversion.pg'),path.join(cwd,'_conversion.pg'));
  fs.writeFileSync(path.join(cwd,'check.pg'),`import {convertInt,truncFloat} from "./_conversion.pg";
function floats(v:int[],signed:bool,single:bool):int[]{
  let r:int[]=[];let i=0;
  while(i<v.length){let x=convertInt(v[i],v[i+1],signed,single);r.push(bridgeF64Lo(x));r.push(bridgeF64Hi(x));i=i+2;}
  return r;
}
function integers(v:int[],signed:bool,wide:bool,sat:bool):int[]{
  let r:int[]=[];let i=0;
  while(i<v.length){
    try {let n=truncFloat(bridgeF64Bits(v[i+1],v[i]),signed,wide,sat);r.push(0);r.push(bridgeNarrow(n));r.push(bridgeNarrow(n>>32));}
    catch(e){r.push(1);r.push(0);r.push(0);}
    i=i+2;
  }return r;
}
export {floats,integers}`);
  run(['build','check.pg','-o','check.pgi']);
  const ints = [0n,-1n,1n,-2n,1n<<63n,(1n<<64n)-1n];
  for(const e of [24n,31n,32n,53n,55n,62n,63n]) {
    for(const delta of [-1025n,-3n,-1n,0n,1n,3n,1025n]) ints.push((1n<<e)+delta);
    // Distinguish a direct i64 -> f32 rounding from an intermediate f64 rounding.
    if(e>24n)ints.push((1n<<e)+(1n<<(e-24n))+1n);
  }
  for(const single of [true,false])for(const signed of [true,false]) {
    const ty=single?'f32':'f64';
    const ref=wasm(`(${ty}.convert_i64_${signed?'s':'u'} (local.get 0))`,'i64',ty);
    check('floats',ints,[signed,single],words(ints.map(n=>bits(ref(n)))));
  }
  const floats=[NaN,Infinity,-Infinity,-0,0,0.7,-0.7,1.9,-1.9,-2147483648.75,4294967295.9];
  for(const e of [31,32,52,63,64])for(const sign of [-1,1]) {
    const n=bits(sign*2**e);
    for(const delta of [-1n,0n,1n]) {
      const v=new DataView(new ArrayBuffer(8));v.setBigUint64(0,n+delta,true);floats.push(v.getFloat64(0,true));
    }
  }
  for(const wide of [true,false])for(const signed of [true,false])for(const sat of [true,false]) {
    const ty=wide?'i64':'i32';
    const op=wasm(`(${ty}.trunc${sat?'_sat':''}_f64_${signed?'s':'u'} (local.get 0))`,'f64',ty);
    const expected=floats.flatMap(x=>{
      try {const n=BigInt(op(x));return [0,...words([wide||signed?n:BigInt.asUintN(32,n)])];}
      catch(e){if(!(e instanceof WebAssembly.RuntimeError))throw e;return [1,0,0];}
    });
    check('integers',floats.map(bits),[signed,wide,sat],expected);
  }
  console.log('Float conversions match WebAssembly on VM and JIT, including rounding, saturation and traps.');
} finally { fs.rmSync(cwd,{recursive:true,force:true}); }
