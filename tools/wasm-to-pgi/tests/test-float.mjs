import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import b from '../../../language/node_modules/binaryen/index.js';
import host from '../host.cjs';

const base=fileURLToPath(new URL('../',import.meta.url));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'float-test-'));
const compiler=process.env.PENGU||'pengu', runner=process.env.PENGU_NATIVE||'pengu-native';
process.chdir(dir);
console.log('Artifacts:',dir);
function translate(wat){
  const m=b.parseText(wat);
  m.setFeatures(b.Features.All);
  assert.ok(m.validate());
  const binary=m.emitBinary();
  fs.writeFileSync('test.wasm',binary);
  execFileSync(process.execPath,[base+'splice.mjs','test.wasm','--all']);
  return new WebAssembly.Instance(new WebAssembly.Module(binary)).exports;
}

// Use integer endpoints on both engines, including for signaling NaNs.
const ops=[];
for(const n of [32,64]){
  const f='f'+n, integer='i'+n, other=n===32?64:32;
  const input=(i,width=n)=>width===64?'(local.get '+i+')':'(i32.wrap_i64 (local.get '+i+'))';
  const fp=i=>'('+f+'.reinterpret_'+integer+' '+input(i)+')';
  function add(name,expr,result=f,exact=false){
    let value=expr;
    if(result[0]==='f')value='(i'+result.slice(1)+'.reinterpret_'+result+' '+expr+')';
    if(result.endsWith('32'))value='(i64.extend_i32_u '+value+')';
    const symbol='op'+ops.length;
    const def='(func (export "'+symbol+'") (param i64 i64) (result i64) '+value+')';
    ops.push({n,name,symbol,def,result,exact});
  }
  for(const op of ['neg','abs','ceil','floor','nearest','trunc','sqrt']){
    add(f+'.'+op,'('+f+'.'+op+' '+fp(0)+')',f,['abs','neg'].includes(op));
  }
  for(const op of ['add','sub','div','mul','min','max','copysign','eq','ne','gt','ge','lt','le']){
    add(f+'.'+op,'('+f+'.'+op+' '+fp(0)+' '+fp(1)+')',/^(eq|ne|gt|ge|lt|le)$/.test(op)?'i32':f,op==='copysign');
  }
  const resize=other===64?'f64.promote_f32':'f32.demote_f64';
  add(resize,'('+resize+' '+fp(0)+')','f'+other);
  add(f+'.nan','('+f+'.const -nan:0x123)',f,true);
  add(f+'.select','(select '+fp(0)+' '+fp(1)+' (i32.const 1))',f,true);
  for(const width of [32,64])for(const sign of ['s','u']){
    const convert=f+'.convert_i'+width+'_'+sign;
    add(convert,'('+convert+' '+input(0,width)+')');
    const sat='i'+width+'.trunc_sat_'+f+'_'+sign;
    add(sat,'('+sat+' '+fp(0)+')','i'+width);
  }
}
const native=translate('(module '+ops.map(x=>x.def).join('\n')+')');
const spec=Object.values(JSON.parse(fs.readFileSync('spliced.json')));
const size=Math.max(...spec.map(x=>x.registers));
const branches=spec.map((f,i)=>'if(op=='+i+'){return '+f.symbol+'(s);}').join('\n');
fs.writeFileSync('oracle.pg','import {'+spec.map(f=>f.symbol).join(',')+'} from "./spliced.pg";\n'+
'function dispatch(op:int,s:int[]):int[]{'+branches+'throw "unknown operation";}\n'+
'function check(start:int,end:int,data:int[]):int[]{let out:int[]=[];let op=start;while(op<end){let i:int=0;while(i<data.length){let s:int[]=[];while(s.length<'+size+'){s.push(0);}s[4]=data[i];s[5]=data[i+1];s[6]=data[i+2];s[7]=data[i+3];s=dispatch(op,s);out.push(s[2]);out.push(s[3]);i=i+4;}op=op+1;}return out;}\nexport {check};\n');
execFileSync(compiler,['build','oracle.pg','-o','oracle.pgi']);
const view=new DataView(new ArrayBuffer(8));
function bits(n,x){
  view['setFloat'+n](0,x,true);
  return n===32?BigInt(view.getUint32(0,true)):view.getBigInt64(0,true);
}
function quietNaN(n,v){
  const mask=n===32?0x7fc00000n:0x7ff8000000000000n;
  return (v&mask)===mask;
}
function cases(n){
  const values=[0,-0,1,-1,0.5,-0.5,1.5,-1.5,2.5,-2.5,3.7,-3.7,2**31,2**32,2**63,2**64,Infinity,-Infinity,NaN].map(x=>bits(n,x));
  values.push(1n,-1n,0x8000000000000001n,0x8000008000000001n,n===32?0x7f800123n:0x7ff0000000000123n);
  return [...values.map(a=>[a,0n]),...values.map(a=>[a,bits(n,3)]),...values.map(a=>[a,bits(n,-0)]),...values.map(a=>[a,a])];
}
const words=v=>[Number(BigInt.asIntN(32,v)),Number(BigInt.asIntN(32,v>>32n))];
for(const tier of ['--vm','--jit']){
  let matched=0;
  for(const n of [32,64]){
    const start=ops.findIndex(op=>op.n===n), end=ops.findLastIndex(op=>op.n===n)+1;
    const pairs=cases(n),data=pairs.flatMap(([x,y])=>[...words(x),...words(y)]);
    const out=JSON.parse(execFileSync(runner,['oracle.pgi','check',tier,'--fuel','100000000','--args',JSON.stringify([start,end,data])]));
    assert.equal(out.length,pairs.length*2*(end-start));
    for(let i=start;i<end;i++){
      const {name,symbol,result,exact}=ops[i];
      for(const [j,[x,y]] of pairs.entries()){
        const at=2*((i-start)*pairs.length+j);
        const actual=BigInt(out[at]>>>0)|(BigInt(out[at+1])<<32n), expected=native[symbol](x,y);
        if(!exact&&result[0]==='f'&&quietNaN(+result.slice(1),expected)){
          assert.ok(quietNaN(+result.slice(1),actual),tier+' '+name+' expected a quiet NaN, got '+actual);
        }else assert.equal(actual,expected,tier+' '+name+' '+[x,y].join(','));
        matched++;
      }
    }
  }
  console.log(tier,{matched});
}

const routes=[32,64].map((n,i)=>`
  (type $fn${n} (func (param f${n}) (result f${n})))
  (elem (i32.const ${i}) $id${n})
  (global $g${n} (mut f${n}) (f${n}.const 0))
  (func $id${n} (type $fn${n}) (param f${n}) (result f${n}) (local.get 0))
  (func (export "pass${n}") (param i${n}) (result i${n})
    (f${n}.store (i32.const 1) (f${n}.reinterpret_i${n} (local.get 0)))
    (global.set $g${n} (call $id${n} (f${n}.load (i32.const 1))))
    (i${n}.reinterpret_f${n} (call_indirect (type $fn${n}) (global.get $g${n}) (i32.const ${i}))))
`).join('');
const reference=translate('(module (memory (export "memory") 1) (table 2 funcref) '+routes+')');
execFileSync(compiler,['build','spliced.pg','-o','spliced.pgi']);
for(const tier of ['--vm','--jit']){
  const {instance,counts}=host.instantiate(dir,tier,runner);
  for(const [n,x] of [[32,0xff800123],[64,0xfff0000000000123n],[32,0x80000000],[64,0x8000000000000000n]]){
    const name='pass'+n;
    assert.equal(instance.exports[name](x),reference[name](x));
    assert.deepEqual(new Uint8Array(instance.exports.memory.buffer,0,1+n/8),new Uint8Array(reference.memory.buffer,0,1+n/8));
  }
  assert.deepEqual(Object.values(counts),[4,2,4,2]);
  console.log(tier,'bit ABI',counts);
}
