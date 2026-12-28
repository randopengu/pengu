// Synchronous disjoint range map. The caller supplies a read-only descriptor
// and a Pengu module. The host never interprets the records.
import {readAll} from './files.mjs';
import {Worker,isMainThread,workerData} from 'node:worker_threads';

const maxInput=16384, maxOutput=262144;
const batch=0, complete=1, failed=2, ready=3;
function signal(control,slot) {
  Atomics.add(control,slot,1);
  Atomics.notify(control,slot);
}
function views(shared) {
  return {control:new Int32Array(shared,0,8), params:new Float64Array(shared,32,4),
    x:new Float64Array(shared,64,maxInput),out:new Float64Array(shared,64+8*maxInput,maxOutput)};
}
// Atomics and file descriptors stay on the host. Jobs_worker supplies
// partitioning, sub-batches, row math and recurrence in the guest module.
function work({id,total,shared,fd,module}) {
  const {control,params,x,out}=views(shared);
  let api,fields,seen=0,at=0,n=0;
  const env={
    Jobs_wait(){
      signal(control,seen?complete:ready);
      // A worker can finish between the coordinator's store and notify.
      // Only a change of batch authorizes the next job.
      let next;
      while((next=Atomics.load(control,batch))===seen)Atomics.wait(control,batch,seen);
      seen=next;
      if(seen<0)return 0;
      const [offset,stride,rows]=params;
      at=api.Jobs_boundary(rows,id,total);
      const end=api.Jobs_boundary(rows,id+1,total);
      fields=[at,end,stride,offset,rows];
      n=end-at;
      return 1;
    },
    Jobs_field:i=>fields[i],
    Jobs_offset:()=>params[0],
    Jobs_receive(p){
      new Float64Array(api.memory.buffer,p+4,params[3]).set(x.subarray(0,params[3]));
    },
    Jobs_read(offset,count,p){
      n=count/params[1];
      if(!Number.isInteger(n)||offset!==params[0]+at*params[1]||at+n>fields[1])
        throw Error('Invalid worker span');
      readAll(fd,offset,new Uint8Array(api.memory.buffer,p+4,count));
    },
    Jobs_reply(p){
      if(at+n>fields[1])throw Error('Invalid worker reply');
      out.set(new Float64Array(api.memory.buffer,p+4,n),at);
      at+=n;
    }
  };
  api=new WebAssembly.Instance(module,{env}).exports;
  api.__pengu_start?.();
  const status=api.Jobs_worker();
  if(status)throw Error('Worker returned status '+status);
}
if(!isMainThread && workerData?.rangeWorker) {
  try {work(workerData);}
  catch(error) {
    const {control}=views(workerData.shared);
    Atomics.store(control,failed,1);
    signal(control,complete);
    signal(control,ready);
    throw error;
  }
}

export class Ranges {
  constructor(fd,module,total) {
    const shared=new SharedArrayBuffer(64+8*(maxInput+maxOutput));
    this.total=total;
    Object.assign(this,views(shared));
    this.workers=Array.from({length:total},(_,id)=>new Worker(new URL(import.meta.url),{
      workerData:{rangeWorker:true,shared,fd,module,id,total}
    }));
    for(const worker of this.workers)worker.on('error',e=>console.error(e.message));
  }
  wait(slot){
    for(;;){
      const n=Atomics.load(this.control,slot);
      if(Atomics.load(this.control,failed))throw new Error('Worker stopped');
      if(n===this.total)return;
      if(n>this.total)throw Error('Duplicate worker completion');
      if(Atomics.wait(this.control,slot,n,60000)==='timed-out')throw new Error('Stalled worker');
    }
  }
  map(offset,stride,rows,input,output){
    if(stride<0||stride>4<<20||rows<0||rows>maxOutput||rows>output.length||input.length>maxInput)
      throw new RangeError('Invalid record dimensions');
    this.params.set([offset,stride,rows,input.length]);
    this.x.set(input);
    Atomics.store(this.control,complete,0);
    // Every previous job is acknowledged, so two alternating values suffice.
    Atomics.store(this.control,batch,Atomics.load(this.control,batch)===1?2:1);
    Atomics.notify(this.control,batch);
    this.wait(complete);
    output.set(this.out.subarray(0,rows));
  }
  async close(){
    Atomics.store(this.control,batch,-1);
    Atomics.notify(this.control,batch);
    await Promise.all(this.workers.map(w=>w.terminate()));
  }
  ready(){this.wait(ready);}
}
