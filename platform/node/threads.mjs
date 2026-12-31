// Only TaskPort/AtomicPort importers load worker_threads. Each nodeProgram()
// owns its words. An isolated worker receives the module and copied i32 data.
import {Worker} from 'node:worker_threads';

function atomic(words,frame){
  const [op,i,ah,al,bh,bl]=frame;
  if(frame.length!==6||i<0||i>=words.length)return -1;
  const a=(BigInt(ah>>>0)<<32n)|BigInt(al>>>0);
  let v;
  switch(op){
    case 1:v=Atomics.load(words,i);break;
    case 2:v=Atomics.store(words,i,a);break;
    case 3:v=Atomics.add(words,i,a);break;
    case 4:v=Atomics.sub(words,i,a);break;
    case 5:v=Atomics.compareExchange(words,i,a,(BigInt(bh>>>0)<<32n)|BigInt(bl>>>0));break;
    default:return -1;
  }
  frame[2]=Number(v>>32n);frame[3]=Number(v&0xffffffffn);
  return 0;
}

export function threads(mem,module,base,group){
  const words=group?.words??new BigUint64Array(new SharedArrayBuffer(8192));
  const handles=new Map();
  const runnable=!group&&WebAssembly.Module.exports(module)
    .some(e=>e.kind==='function'&&e.name==='ThreadMain_run');
  const running=new Set();
  let next=0;
  function start(frame){
    if(!runnable||frame[1]<0||frame.length>65538||next===2147483647)return -1;
    // The parent can run synchronous Pengu code for many worker lifetimes.
    // Read completion from the workers even if no exit event was delivered.
    if(running.size>=64){
      for(const flag of running)if(Atomics.load(flag,0)!==0)running.delete(flag);
      if(running.size>=64)return -1;
    }
    const done=new Int32Array(new SharedArrayBuffer(4));
    const worker=new Worker(new URL('./thread-worker.mjs',import.meta.url),{
      workerData:{module,base,words,done,kind:frame[1],payload:frame.slice(2)},execArgv:[]
    });
    running.add(done);
    worker.once('error',e=>{Atomics.store(done,0,-1);console.error('Pengu worker:',e.message);});
    worker.once('exit',()=>{
      Atomics.compareExchange(done,0,0,-1);
      running.delete(done);
    });
    handles.set(++next,{worker,done});
    return next;
  }
  function request(ptr){
    const frame=mem.view(ptr);
    const [op,id]=frame;
    if(frame.length<2)return -1;
    if(op===1)return start(frame);
    const job=handles.get(id);
    if(!job||frame.length!==2)return -1;
    if(op===2)return Atomics.load(job.done,0)===0?0:1;
    if(op!==3)return -1;
    handles.delete(id);
    job.worker.unref();
    return 0;
  }
  return {
    imports:{TaskPort_request:request,AtomicPort_request:p=>atomic(words,mem.view(p))},
    close(){
      for(const {worker} of handles.values())worker.unref();
      handles.clear();
    }
  };
}
