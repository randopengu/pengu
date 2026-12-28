// A synchronous Pengu call can await asynchronous Node I/O on a worker.
// One transfer per call. The response is queued before the caller wakes up.
import {Worker,MessageChannel,receiveMessageOnPort,workerData} from 'node:worker_threads';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

if(workerData?.penguChannel){
  const {file,port,signal}=workerData;
  let service;
  port.on('message',async ([method,json])=>{
    let result;
    try{
      service??=await import(file);
      const value=method?await service.default(method,JSON.parse(json)):await service.close?.();
      result=JSON.stringify({value:value??null});
    }catch(e){result=JSON.stringify({error:e.message,kind:e.name,code:e.code});}
    port.postMessage(result);
    Atomics.store(signal,0,1);
    Atomics.notify(signal,0);
  });
}

export function channels({string,encode},base){
  const active=new Map();
  let next=0;
  function connect(path){
    const file=pathToFileURL(resolve(base,string(path))).href;
    const {port1,port2}=new MessageChannel();
    const signal=new Int32Array(new SharedArrayBuffer(4));
    const worker=new Worker(new URL(import.meta.url),{
      workerData:{penguChannel:true,file,port:port2,signal},transferList:[port2],execArgv:[]
    });
    worker.on('error',e=>{Atomics.store(signal,0,-1);Atomics.notify(signal,0);});
    active.set(++next,{worker,signal,port:port1});return next;
  }
  function call(id,method,json,ms){
    const job=active.get(id);
    if(!job||ms<=0)throw Error('Invalid service or timeout');
    const {port,signal}=job;
    Atomics.store(signal,0,0);
    port.postMessage([method,json]);
    if(Atomics.wait(signal,0,0,ms)==='timed-out'||Atomics.load(signal,0)<0){
      end(id);
      throw Error('No reply to '+method+' within '+ms+' ms');
    }
    return receiveMessageOnPort(port).message;
  }
  function end(id){
    const {worker,port}=active.get(id);
    active.delete(id);port.close();worker.terminate();
  }
  function close(id){
    try{return call(id,'','null',15000);}
    finally{if(active.has(id))end(id);}
  }
  return {imports:{
    Service_open:connect,
    Service_request:(id,method,data,ms)=>encode(call(id,string(method),string(data),ms)),
    Service_finish:id=>encode(close(id))
  },close(){for(const id of active.keys())close(id);}};
}
