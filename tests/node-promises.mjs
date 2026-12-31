import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test,after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {nodeProgram} from '../platform/node/host.mjs';

const dir=mkdtempSync(join(tmpdir(),'pengu-promise-'));
after(()=>rmSync(dir,{recursive:true,force:true}));
const bin=fileURLToPath(new URL('../bin/pengu',import.meta.url));
function source(name,code){
  const file=join(dir,name+'.pg');writeFileSync(file,code);return file;
}
function run(code,...args){
  const r=spawnSync(bin,args,{cwd:dir,encoding:'utf8',timeout:30000});
  assert.equal(r.status,code,r.stderr||r.stdout);return r;
}

test('eager launch, cross-method state, overlap and repeatable results',async()=>{
  const file=source('overlap',`
component Port {async wasm function wait(n:int):string;}
component App {
    state {saved:Promise<string> | null=null;}
    function begin():void {this.saved=Port.wait(1);}
    async function read(p:Promise<string>):string {return await p;}
    async function main():string {
        this.begin();
        const second=Port.wait(2);
        const b=await second;
        const first=this.saved as Promise<string>;
        return b+await this.read(first)+await second+await first;
    }
}
export {App}`);
  const jobs=[];
  const app=await nodeProgram(file,{base:dir,imports:mem=>({
    Port_wait:n=>new Promise(resolve=>jobs.push({n,resolve:s=>resolve(mem.encode(s))}))
  })});
  try{
    const result=app.invoke('App_main');
    assert.deepEqual(jobs.map(j=>j.n),[1,2]);
    jobs[1].resolve('🐧');jobs[0].resolve('Я');
    assert.equal(await result,'🐧Я🐧Я');
  }finally{app.close();}
});

test('guest jobs retain independent failures, arrays, records, and cleanup order',()=>{
  const file=source('guest',`
import {NodeAsync} from "packages/node/async.pg";
struct Row { value:decimal, ok:bool }
component Demo {
    async function fetch(name:string):Row {
        await NodeAsync.immediate();
        if(name!="ok"){throw name;}
        return {value:0.5,ok:true};
    }
    function startJob(name:string):Promise<Row>{return this.fetch(name);}
    async function main():void {
        const xs:Promise<Row>[]=[this.startJob("a"),this.startJob("ok"),this.startJob("b")];
        const err=NodeAsync.reject("host");
        try{await xs[2];}catch(e){log(e);}
        const row=await xs[1];
        log(row.value);log(row.ok);
        try{await xs[0];}catch(e){log(e);}finally{log("end");}
        try{await xs[2];}catch(e){log(e);}
        try{await err;}catch(e){log(e);}
        try{await err;}catch(e){log(e);}
        log(xs[0]==xs[0]);log(xs[1]!=xs[0]);
    }
}
export {Demo}`);
  run(0,'build',file,'--target','node','-o','guest.wasm');
  for(const path of [file,'guest.wasm'])
    assert.equal(run(0,'node',path).stdout,'b\n0.5\ntrue\na\nend\nb\nhost\nhost\ntrue\ntrue\n');
});

test('host promises preserve wide, decimal and boolean values',async()=>{
  const file=source('wide',`
component Port {
    async wasm function count():long;
    async wasm function ratio():decimal;
    async wasm function ok():bool;
}
component App {
    async function main():void {
        const a=Port.count();const b=Port.ratio();const c=Port.ok();
        log(await c);log(await a);log(await b);log(await a);
    }
}
export {App}`);
  const log=[];
  const app=await nodeProgram(file,{base:dir,log:x=>log.push(x),imports:()=>({
    Port_count:async()=>9007199254740993n, Port_ratio:async()=>0.25, Port_ok:async()=>true
  })});
  try{
    await app.invoke('App_main');
    assert.deepEqual(log,[true,'9007199254740993',0.25,'9007199254740993']);
  }finally{app.close();}
});

test('reject discarded, mismatched or synchronously awaited promises',()=>{
  for(const [body,diagnostic] of [
    ['const p:Promise<string> = NodeAsync.turn();',/PGB132/],
    ['NodeAsync.turn();',/PGB387/],
    ['const p=NodeAsync.turn();await p;',/PGB387/]
  ]){
    const f=source('bad',`import {NodeAsync} from "packages/node/async.pg";
component Bad {function main():void {${body}}}
export {Bad}`);
    assert.match(run(1,'check',f,'--target','node').stderr,diagnostic);
  }
});
