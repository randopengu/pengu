import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import b from '../../../language/node_modules/binaryen/index.js';
import os from 'node:os';

const base=path.dirname(path.dirname(fileURLToPath(import.meta.url))),dir=fs.mkdtempSync(path.join(os.tmpdir(), 'wide-test-'));
process.chdir(dir);
const unary=['clz','ctz','popcnt','eqz','extend8_s','extend16_s','extend32_s'];
const binary=['add','sub','mul','div_u','rem_u','div_s','rem_s','and','or','xor','shl','shr_s','shr_u','rotl','rotr','eq','ne','lt_s','lt_u','le_s','le_u','gt_s','gt_u','ge_s','ge_u'];
const is32=op=>/^(eq|ne|lt|le|gt|ge)/.test(op);
const ops=[...unary,...binary];
const parts=ops.map((op,i)=>'(func $op'+i+' (export "op'+i+'") (param i64 i64) (result '+(is32(op)?'i32':'i64')+') (i64.'+op+' (local.get 0) '+(unary.includes(op)?'':'(local.get 1)')+'))');
const m=b.parseText('(module '+parts.join('\n')+')');m.setFeatures(b.Features.All);assert.ok(m.validate());fs.writeFileSync('ops.wasm',m.emitBinary());
const wasm=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('ops.wasm'))).exports;
execFileSync(process.execPath,[base+'/splice.mjs','ops.wasm',...ops.map((_,i)=>String(i))]);
const spec=Object.values(JSON.parse(fs.readFileSync('spliced.json')));
const cases=[
 [0n,1n],[0xffff_ffffn,1n],[0x1_0000_0000n,-1n],[-1n,63n],[-1n,64n],[1n,32n],
 [-0x8000_0000_0000_0000n,2n],[0x7fff_ffff_ffff_ffffn,-33n],[0x1020304080ff1020n,0x5566778801234567n],
 [-0x7fff_ffff_0000_0001n,-0x1234567800000100n],[0x100000001n,31n]
];
let seed=13n;const next=()=>{seed=BigInt.asUintN(64,seed*6364136223846793005n+1442695040888963407n);return BigInt.asIntN(64,seed);};
for(let i=0;i<40;i++)cases.push([next(),next()]);
const words=v=>[Number(BigInt.asIntN(32,v)),Number(BigInt.asIntN(32,v>>32n))];
const pgImports=spec.map((f,i)=>'import {f'+i+'} from "./f'+i+'.pg";').join('\n');
const branches=ops.map((_,i)=>'if(op=='+i+'){return f'+i+'(s);}').join('\n');
const runner=process.env.PENGU_NATIVE||'pengu-native';
const compiler=process.env.PENGU||'pengu';
const groups=[];
for(let offset=0;offset<ops.length;offset+=8){
 const name='run'+offset, ops8=ops.slice(offset,offset+8);
 fs.writeFileSync(name+'.pg',ops8.map((_,j)=>pgImports.split('\n')[offset+j]).join('\n')+
 '\nfunction '+name+'(op:int,s:int[]):int[]{\n'+branches.split('\n').slice(offset,offset+8).join('\n')+'\nthrow "bad op";}\nexport {'+name+'};');groups.push(name);
}
const registers=Math.max(...spec.map(f=>f.registers));
fs.writeFileSync('oracle.pg',groups.map(n=>'import {'+n+'} from "./'+n+'.pg";').join('\n')+'\nfunction check(op:int,data:int[]):int[]{let out:int[]=[];let i:int=0;while(i<data.length){let s:int[]=[];while(s.length<'+registers+'){s.push(0);}s[4]=data[i];s[5]=data[i+1];s[6]=data[i+2];s[7]=data[i+3];'+groups.map((n,j)=>(j?'else ':'')+'if(op<'+(j+1)*8+'){s='+n+'(op,s);}').join('')+'out.push(s[2]);out.push(s[3]);i=i+4;}return out;}\nexport {check};\n');
execFileSync(compiler,['build','oracle.pg','-o','oracle.pgi']);
const rows={};const data=cases.flatMap(([a,b])=>[...words(a),...words(b)]);
for(const tier of ['--vm','--jit']){
 let count=0;
 for(const [i,op] of ops.entries()){
  const want=cases.flatMap(([a,b])=>{const v=wasm['op'+i](a,b);return typeof v==='bigint'?words(v):[v,0]});
  const actual=JSON.parse(execFileSync(runner,['oracle.pgi','check',tier,'--fuel','100000000','--args',JSON.stringify([i,data])],{encoding:'utf8'}));
  assert.deepEqual(actual,want,tier+' '+op);count+=cases.length;
 }
 for(const [op,a,c] of [['div_s',1n,0n],['rem_u',2n,0n],['div_s',-(1n<<63n),-1n]]){
  assert.throws(()=>wasm['op'+ops.indexOf(op)](a,c),WebAssembly.RuntimeError);
  const args=JSON.stringify([ops.indexOf(op),[...words(a),...words(c)]]);
  assert.throws(()=>execFileSync(runner,['oracle.pgi','check',tier,'--args',args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}),e=>/integer (divide by zero|overflow)/i.test(String(e.stderr)));
 }
 rows[tier]={matched:count,traps:3};console.log(tier,rows[tier]);
}
fs.writeFileSync(dir+'/wide-results.json',JSON.stringify({cases:cases.length,operations:ops,tiers:rows,image:dir+'/oracle.pgi'},null,1)+'\n');

console.log('Artifacts:',dir);
