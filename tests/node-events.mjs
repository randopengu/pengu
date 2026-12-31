import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test,after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {nodeProgram} from '../platform/node/host.mjs';

const dir=mkdtempSync(join(tmpdir(),'pengu-errors-'));
after(()=>rmSync(dir,{recursive:true,force:true}));
const bin=fileURLToPath(new URL('../bin/pengu',import.meta.url));
function source(name,body){
  const path=join(dir,name+'.pg');
  writeFileSync(path,`
import {NodeEvents} from "packages/node/events.pg";
import {NodeAsync} from "packages/node/async.pg";
import {NodeError, Error} from "packages/node/errors.pg";
component Demo {${body}}
export {Demo}`);
  return path;
}
function run(...args){
  const r=spawnSync(bin,args,{cwd:dir,encoding:'utf8',timeout:30000});
  assert.equal(r.status,0,r.stderr||r.stdout);return r;
}

test('typed closures receive real errors, including during suspension, then restore host listeners',async()=>{
  const file=source('host',`
    function report(e:Error):void {
        log(e.name);log(e.message);log(e.stack!=null);
        log(NodeError.kind(e.cause));
        if(NodeError.isError(e.cause)){log(NodeError.asError(e.cause).message);}
    }
    async function main():void {
        const before=NodeEvents.listeners("warning");
        log(before.length);
        NodeEvents.removeAllListeners("warning");
        NodeEvents.on("warning",this.report);
        NodeEvents.once("warning",this.report);
        const current=NodeEvents.listeners("warning");
        log(current.length);log(current.includes(this.report));
        NodeEvents.off("warning",this.report);
        let prefix="seen ";
        NodeEvents.once("warning",(e)=>{log(prefix+e.message);});
        await NodeAsync.immediate();
    }
    function stop():void {NodeEvents.off("warning",this.report);}
  `);
  const bus=new EventEmitter(),events=[];
  function host(){events.push('host');}
  bus.on('warning',host);
  const app=await nodeProgram(file,{base:dir,emitter:bus,log:x=>events.push(x)});
  try{
    const waiting=app.invoke('Demo_main');
    const err=new TypeError('bad',{cause:new Error('disk')});
    bus.emit('warning',err);bus.emit('warning',err);
    await waiting;
    app.invoke('Demo_stop');
    assert.equal(bus.listenerCount('warning'),0);
    const one=['TypeError','bad',true,'object','disk'];
    assert.deepEqual(events,[1,2,true,...one,'seen bad',...one]);
  }finally{app.close();}
  assert.deepEqual(bus.listeners('warning'),[host]);
});

test('the real CLI delivers scheduled process warnings before disposing PG or Wasm',()=>{
  const file=source('warning',`
    function main():void {
        NodeEvents.removeAllListeners("warning");
        const original=NodeError.withCause("missing",NodeError.fromText("store"));
        NodeEvents.once("warning",(e)=>{
            log(original==e);log(NodeError.text(e));log(NodeError.describe(e.cause));
        });
        NodeEvents.emitWarning(original);
        log("before");
    }
  `);
  run('build',file,'--target','node','-o','warning.wasm');
  for(const path of [file,'warning.wasm']){
    const r=run('node',path);
    assert.equal(r.stdout,'before\ntrue\nError: missing\nstore\n');
    assert.equal(r.stderr,'');
  }
});

test('temporarily removing one external listener preserves position, once and later additions',async()=>{
  const file=source('order',`
    function main():void {
        const old=NodeEvents.listeners("warning");
        NodeEvents.off("warning",old[1]);
    }
  `);
  const bus=new EventEmitter(),calls=[];
  const a=()=>calls.push('a'),b=()=>calls.push('b'),c=()=>calls.push('c'),d=()=>calls.push('d');
  bus.on('warning',a);bus.once('warning',b);bus.on('warning',c);
  const app=await nodeProgram(file,{base:dir,emitter:bus});
  try{
    app.invoke('Demo_main');
    assert.deepEqual(bus.listeners('warning'),[a,c]);
    bus.on('warning',d);
  }finally{app.close();}
  bus.emit('warning',new Error('first'));bus.emit('warning',new Error('second'));
  assert.deepEqual(calls,['a','b','c','d','a','c','d']);
});

test('callback errors propagate to the sender, named identity and closure identity differ',()=>{
  const file=source('error',`
    function main():void {
        const first:(Error)=>void=(e)=>{throw e.message;};
        const other:(Error)=>void=(e)=>{throw e.message;};
        const xs:((Error)=>void)[]=[first];
        log(xs.includes(other));
        NodeEvents.on("error",first);
        try{NodeEvents.emit("error",NodeError.create("caught"));}
        catch(err){log(err);}
        NodeEvents.off("error",first);
        log(NodeEvents.listeners("error").length);
    }
  `);
  assert.equal(run('node',file).stdout,'false\ncaught\n0\n');
});
