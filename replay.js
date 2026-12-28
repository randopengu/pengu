// Verification worker for the exact same client.wasm as the embedded demo.
import {loadPenguSession} from './session.js';
import {bindPengu} from './abi.js';

async function read(path,method='arrayBuffer'){
  const response=await fetch(path);
  if(!response.ok)throw Error(path+' returned '+response.status);
  return response[method]();
}
async function load(module,_,{imports}){
  const {exports}=await WebAssembly.instantiate(module,{env:imports});
  return {exports,memory:exports.memory};
}
async function verify(){
  const [client,driver,text,expected]=await Promise.all([
    read('client.wasm').then(WebAssembly.compile),read('replay.wasm').then(WebAssembly.compile),
    read('mission.trace','text'),read('expected.json','json')
  ]);
  let session,records;
  const {call,mem}=bindPengu(driver,()=>({
    Recorder_step:(i,...args)=>{session.step(...args);records.set(session.words(),i*session.frameSize());}
  }));
  const frames=call('Replay_load',text),runs=[];
  for(let i=0;i<call('Replay_runs');i++){
    session=await loadPenguSession(load,client);session.reset();
    records??=new Int32Array(frames*session.frameSize());
    call('Replay_record',i);
    const digest=await crypto.subtle.digest('SHA-256',records);
    const sha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    runs.push({z:call('Replay_position',mem.array(session.words())),mode:session.currentMode(),sha256});
  }
  const strings=arr=>mem.array(arr.map(mem.encode));
  const match=!!call('Replay_equal',strings(expected),strings(runs.map(r=>r.sha256)));
  postMessage({runs,frames,expected,match});
}
verify().catch(error=>postMessage({error:error.message}));
