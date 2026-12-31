// Executor callbacks may outlive the executor and even the first settlement.
export function deferredPorts(mem,invoke,events){
  let next=1,closed=false;
  const slots=new Map(),timers=new Map();
  function open(){
    const id=next++;
    let finish;
    const ready=new Promise(done=>{finish=done;});
    slots.set(id,{ready,finish});
    return id;
  }
  function settle(id,message){
    const slot=slots.get(id);
    if(!slot?.finish)return false;
    slot.finish(message);
    slot.finish=null;
    return true;
  }
  async function wait(id){
    const slot=slots.get(id);
    if(!slot)throw Error('Unknown deferred promise');
    const reason=await slot.ready;
    slots.delete(id);
    if(reason!==undefined)throw Error(reason);
  }
  function schedule(name,fn,start,stop){
    const token=next++;
    let handle;
    const release=events.retain();
    handle=start(()=>{
      timers.delete(token);
      try{if(!closed)invoke('NodeDeferred_'+name+':0',fn);}
      finally{release();}
    });
    if(stop)timers.set(token,()=>{stop(handle);release();});
    return token;
  }
  return {imports:{
    NodeDeferred_open:open,
    NodeDeferred_resolve:id=>+settle(id),
    NodeDeferred_reject:(id,p)=>settle(id,mem.string(p)),
    NodeDeferred_wait:wait,
    NodeDeferred_timer:(fn,ms)=>schedule('timer',fn,cb=>setTimeout(cb,ms),clearTimeout),
    NodeDeferred_cancel:token=>{timers.get(token)?.();timers.delete(token);},
    NodeDeferred_timeout:(fn,ms)=>schedule('timeout',fn,cb=>setTimeout(cb,ms),clearTimeout),
    NodeDeferred_immediate:fn=>schedule('immediate',fn,setImmediate,clearImmediate),
    NodeDeferred_microtask:fn=>schedule('microtask',fn,queueMicrotask)
  },close(){
    closed=true;
    for(const stop of timers.values())stop();
    timers.clear();
    for(const id of slots.keys())settle(id,'Program closed');
    slots.clear();
  }};
}
