import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test,after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {nodeProgram} from '../platform/node/host.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'pengu-async-'));
after(()=>rmSync(dir,{recursive:true,force:true}));
const put=(name,code)=>writeFileSync(join(dir,name+'.pg'),code);
function run(code,...args){
  const r=spawnSync(join(root,'bin/pengu'),args,{cwd:dir,encoding:'utf8',timeout:30000});
  assert.equal(r.status,code,r.stderr||r.stdout);
  return r;
}

test('await the real host, decode typed results and resume after a rejection',async()=>{
  put('host',`
component Port { async wasm function pause():string; }
component Demo {
    async function word():string {return await Port.pause()+"!";}
    async function check():bool {const x=await this.word();return x=="hi!";}
    async function recover():string {
        try{return await this.word();}catch(err){return "caught "+err;}
    }
    function alive():int {return 2;}
}
export {Demo}`);
  let complete;
  const app=await nodeProgram(join(dir,'host.pg'),{base:dir,imports:mem=>({
    Port_pause:()=>new Promise((resolve,reject)=>{
      complete=text=>text?resolve(mem.encode(text)):reject(Error('read failed'));
    })
  })});
  try{
    const suspended=app.invoke('Demo_check');
    assert.throws(()=>app.invoke('Demo_alive'),/reenter/);
    await new Promise(resolve=>setImmediate(resolve));
    complete('hi');
    assert.equal(await suspended,true);
    const caught=app.invoke('Demo_recover');
    complete();
    assert.equal(await caught,'caught read failed');
    const uncaught=app.invoke('Demo_word');
    complete();
    await assert.rejects(uncaught,/read failed/);
    const next=app.invoke('Demo_word');
    complete('🐧');
    assert.equal(await next,'🐧!');
    assert.equal(app.invoke('Demo_alive'),2);
  }finally{app.close();}
});

test('immediate yields to the Node check phase instead of just a microtask',async()=>{
  put('immediate',`
import {NodeAsync} from "packages/node/async.pg";
component Example {
    async function run():void {
        log("start");
        await NodeAsync.immediate();
        log("end");
    }
}
export {Example}`);
  const order=[];
  const app=await nodeProgram(join(dir,'immediate.pg'),{base:dir,log:s=>order.push(s)});
  try{
    const first=new Promise(done=>setImmediate(()=>{order.push('check');done();}));
    const pending=app.invoke('Example_run');
    order.push('caller');
    await Promise.all([first,pending]);
    assert.deepEqual(order,['start','caller','check','end']);
  }finally{app.close();}
});

test('source and precompiled CLI both wait for I/O and keep the process ABI',()=>{
  put('io',`
import {NodeProcess} from "packages/node/runtime.pg";
import {NodeAsync} from "packages/node/async.pg";
component Demo {
    async function main():void {
        const args=NodeProcess.argv().slice(2);
        NodeProcess.setEnv("PENGU_TEST_EMPTY","");
        log(NodeProcess.env("PENGU_TEST_EMPTY") ?? "missing");
        NodeProcess.deleteEnv("PENGU_TEST_EMPTY");
        log(NodeProcess.env("PENGU_TEST_EMPTY") ?? "missing");
        await NodeAsync.writeText("result.txt",args.join(":"));
        await NodeAsync.sleep(1);
        try{await NodeAsync.readText("absent");}
        catch(e){log(e.includes("ENOENT"));}
        finally{log("finally");}
        log(await NodeAsync.readText("result.txt"));
        NodeProcess.write(true,"done");
        NodeProcess.setExitCode(17.0);
    }
}
export {Demo}`);
  run(0,'build','io.pg','--target','node','-o','io.wasm');
  for(const path of ['io.pg','io.wasm']){
    const r=run(17,'node',path,'--','猫','--value');
    assert.equal(r.stdout,'\nmissing\ntrue\nfinally\n猫:--value\n');
    assert.equal(r.stderr,'done');
    assert.equal(readFileSync(join(dir,'result.txt'),'utf8'),'猫:--value');
  }
});

test('an int result can suspend, even across forward calls to a mixed coordinator',()=>{
  put('mixed',`
import {NodeAsync} from "packages/node/async.pg";
component Mixed {
    async function main():int {return await this.compute();}
    async function compute():int {
        await NodeAsync.turn();
        const n=await this.double(20);
        return n+2;
    }
    async function double(x:int):int {return x*2;}
}
export {Mixed}`);
  assert.equal(run(0,'node','mixed.pg').stdout.trim(),'42');
});

test('keep old async integer workers and reject ambiguous calls',()=>{
  assert.equal(run(0,'node',join(root,'tests/programs/concurrent/async.pg'),'Probe_run').stdout.trim(),'42');
  for(const [body,code] of [
    ['function main():void {NodeAsync.turn();}',387],
    ['function main():void {await NodeAsync.turn();}',387],
    ['async function main():void {await this.sync();}',388],
    ['async function generic<T>(v:T):T {return v;}',389]
  ]){
    put('invalid',`import {NodeAsync} from "packages/node/async.pg";
component Demo { function sync():void {} ${body} }
export {Demo}`);
    const r=run(1,'check','invalid.pg','--target','node');
    assert.match(r.stdout+r.stderr,new RegExp('PGB'+code));
  }
});
