// An actual worker cannot complete until the parent releases the gate.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {nodeProgram} from '../platform/node/host.mjs';

import {threads} from '../platform/node/threads.mjs';

const emptyModule=new WebAssembly.Module(Uint8Array.of(0,97,115,109,1,0,0,0));
const absent=threads({view:()=>Int32Array.of(1,7)},emptyModule,process.cwd());
assert.equal(absent.imports.TaskPort_request(0),-1);
absent.close();

const file='tests/programs/concurrent/detach.pg';
const app=await nodeProgram(file);
const invoke=(method,...args)=>app.invoke('ThreadMain_'+method,...args);
async function waitFor(test){
  const end=Date.now()+12000;
  while(!test()){
    if(Date.now()>end)throw Error('Worker timeout');
    await delay(5);
  }
}
try{
  assert.equal(invoke('edges'),42);
  const a=invoke('start'),b=invoke('start');
  await waitFor(()=>invoke('value',1)===2n);
  assert.equal(Number(invoke('finished',a)),0);
  invoke('detach',a);
  assert.equal(invoke('invalid',a),42);
  assert.equal(invoke('value',2),0n);
  invoke('allow');
  await waitFor(()=>invoke('value',2)===84n&&invoke('finished',b));
  invoke('detach',b);
  // A synchronous Pengu task may start another one before the parent
  // event loop has had a chance to deliver a single worker exit event.
  for(let i=0;i<70;i++){
    const id=invoke('start');
    const until=Date.now()+10000;
    while(!invoke('finished',id)){
      if(Date.now()>until)throw Error('Synchronous worker timeout');
    }
    invoke('detach',id);
  }
  assert.equal(invoke('value',2),72n*42n);
  const fresh=await nodeProgram(file);
  try{ assert.equal(fresh.invoke('ThreadMain_value',2),0n); }
  finally{fresh.close();}
  console.log('detach passed: two live workers and 70 sequential tasks, copied arguments, isolated sessions, 64-bit atomics');
}finally{
  invoke('allow');
  app.close();
}
