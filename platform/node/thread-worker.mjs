import {workerData} from 'node:worker_threads';
import {nodeProgram} from './host.mjs';

const {module,base,words,done,kind,payload}=workerData;
try{
  const app=await nodeProgram(module,{base,threadGroup:{words}});
  try{
    const result=app.invoke('ThreadMain_run',kind,app.mem.array(payload));
    if(result!==0)throw Error('Worker returned a failure status');
  }finally{
    app.close();
  }
  Atomics.store(done,0,1);
}catch(error){
  Atomics.store(done,0,-1);
  throw error;
}
