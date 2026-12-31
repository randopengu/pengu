import {isNativeError} from 'node:util/types';
import {errorValues} from './errors.mjs';
import {setImmediate} from 'node:timers/promises';

// Node delivers emitWarning on nextTick. Keep every module in the graph
// alive through delivery, even when a synchronous main has just returned.
export function eventQueue(onExit){
  let queued=false;
  const pending=new Set();
  return {
    onExit,guests:new WeakSet(),
    schedule(){queued=true;},
    retain(){
      let release;
      const job=new Promise(done=>{release=done;});
      pending.add(job);
      return ()=>{pending.delete(job);release();};
    },
    async drain(){
      while(queued||pending.size){
        if(queued){queued=false;await setImmediate();}
        else await Promise.all(pending);
      }
    }
  };
}

// Reinsert removed listeners at their former positions, keeping the
// original once wrappers and listeners the host added in the meantime.
function restore(bus,event,removed){
  const current=bus.rawListeners(event),target=current.slice();
  for(const {raw,previous} of removed.reverse()){
    const index=target.lastIndexOf(previous)+1;
    target.splice(index,0,raw);
  }
  let common=0;
  while(common<current.length&&current[common]===target[common])common++;
  if(!common&&current.every((fn,i)=>fn===target[i+removed.length])){
    for(let i=removed.length-1;i>=0;i--)bus.prependListener(event,target[i]);
    return;
  }
  for(let i=current.length-1;i>=common;i--)bus.removeListener(event,current[i]);
  for(let i=common;i<target.length;i++)bus.on(event,target[i]);
}

// One subscription per registration. Identity comes from the guest's typed
// closure, not its spelling. Remove only the most recent matching registration.
export function eventPorts(mem,invoke,queue,bus=process){
  const values=errorValues(mem,invoke),owned=new Map(),removed=new Map();
  const snapshots=new WeakMap(),exits=[];
  const byFn=new Map(),external=[],bound=new Map();
  const key=p=>mem.string(p);
  const callback=(site,...args)=>invoke('NodeEvents_'+site,...args);
  function proxy(event,raw,make){
    const fn=raw.listener??raw;
    if(owned.has(raw))return owned.get(raw).fn;
    if(byFn.has(fn))return byFn.get(fn);
    const id=external.push({event,fn})-1;
    const ptr=callback('snapshot:1',make,id);
    byFn.set(fn,ptr);
    bound.set(ptr,fn);
    return ptr;
  }
  function subscribe(p,fn,convert,once){
    const event=key(p);
    function run(error){
      if(once){bus.removeListener(event,run);owned.delete(run);}
      if(!isNativeError(error))throw TypeError('Expected Error for '+event);
      const ptr=snapshots.get(error)??callback('subscribe:2',convert,values.save(error));
      snapshots.set(error,ptr);
      callback('subscribe:1',fn,ptr);
    }
    owned.set(run,{event,fn});
    queue.guests.add(run);
    bus.on(event,run);
  }
  function drop(event,raw){
    // A sibling module in this graph owns its own cleanup. Restoring its
    // callback after disposal would invoke a closed Wasm instance.
    if(!owned.delete(raw)&&!queue.guests.has(raw)){
      if(!removed.has(event))removed.set(event,[]);
      const list=bus.rawListeners(event).filter(fn=>!queue.guests.has(fn));
      const previous=list[list.lastIndexOf(raw)-1];
      removed.get(event).push({raw,previous});
    }
    bus.removeListener(event,raw);
  }
  function off(p,fn){
    const event=key(p);
    for(const raw of bus.rawListeners(event).reverse()){
      if(owned.get(raw)?.fn===fn||bound.get(fn)===(raw.listener??raw)){
        drop(event,raw);return;
      }
    }
  }
  function clear(p){
    const event=key(p);
    for(const raw of bus.rawListeners(event).reverse())drop(event,raw);
  }
  function snapshot(p,make){
    const event=key(p);
    return mem.array(bus.rawListeners(event).map(fn=>proxy(event,fn,make)));
  }
  function close(){
    for(const remove of exits.splice(0))remove();
    for(const [run,{event}] of owned)bus.removeListener(event,run);
    for(const [event,list] of removed)restore(bus,event,list);
    owned.clear();removed.clear();values.close();external.length=0;bound.clear();byFn.clear();
  }
  function update(ptr,...args){
    const error=values.update(...args);
    snapshots.set(error,ptr);
    return error;
  }
  const imports={
    ...values.imports,
    NodeEvents_onSignal:(p,fn,once)=>{
      const event=key(p);
      if(!['SIGINT','SIGTERM','SIGHUP'].includes(event))throw Error('Unsupported signal');
      function run(){
        if(once){bus.removeListener(event,run);owned.delete(run);}
        callback('onSignal:1',fn);
      }
      owned.set(run,{event,fn});
      queue.guests.add(run);
      bus.on(event,run);
    },
    NodeEvents_onExit:fn=>{
      if(!queue.onExit)throw Error('Process exit requires a program launcher');
      exits.push(queue.onExit(()=>callback('onExit:0',fn)));
    },
    NodeEvents_subscribe:subscribe,
    NodeEvents_off:off,
    NodeEvents_snapshot:snapshot,
    NodeEvents_removeAllListeners:clear,
    NodeEvents_forward:(id,error)=>{external[id].fn.call(bus,values.error(error));},
    NodeEvents_publish:(event,...args)=>+bus.emit(key(event),update(...args)),
    NodeEvents_warnText:p=>{bus.emitWarning(mem.string(p));queue.schedule();},
    NodeEvents_warn:(...args)=>{bus.emitWarning(update(...args));queue.schedule();}
  };
  return {imports,close,values};
}
