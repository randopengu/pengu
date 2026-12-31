import {ProgramExit} from './system.mjs';

// Each promise owns a result cell in this instance's linear memory. Keeping
// only pending jobs here allows settled promises to be awaited repeatedly
// without retaining JS objects for the lifetime of a long-running program.
export function promisePorts(module,imports,mem,getApi){
  const pending=new Map(),launchers=new Map();
  function fail(ptr,error){
    if(error instanceof ProgramExit){
      const cell=mem.raw(ptr);
      cell[1]=1;cell[2]=error.status;
      return;
    }
    const message=mem.encode(String(error?.message??error));
    mem.raw(ptr)[0]=message;
  }
  function complete(ptr,type,value){
    if(type===3)return;
    const data=new DataView(getApi().memory.buffer,ptr+12,8);
    if(type===5)data.setBigInt64(0,value,true);
    else if(type===6)data.setFloat64(0,value,true);
    else if(type===8)data.setFloat32(0,value,true);
    else data.setInt32(0,value,true);
  }
  function start(run){
    const ptr=mem.array([0,0,0,0]);
    // Calling run now, rather than in a .then, preserves all side effects
    // up to the first suspension, including argument evaluation and writes.
    try{
      const job=run(ptr).catch(error=>fail(ptr,error)).finally(()=>pending.delete(ptr));
      pending.set(ptr,job);
    }catch(error){fail(ptr,error);}
    return ptr;
  }
  async function wait(ptr){
    await pending.get(ptr);
    const cell=mem.raw(ptr);
    if(cell[1])throw new ProgramExit(cell[2]);
    return ptr;
  }
  function guest(id,ptr,args){
    let run=launchers.get(id);
    if(!run){
      run=WebAssembly.promising(getApi()['__pengu_promise_'+id]);
      launchers.set(id,run);
    }
    return run(ptr,...args);
  }
  for(const {name} of WebAssembly.Module.imports(module)){
    if(name==='pengu:wait'){
      imports[name]=new WebAssembly.Suspending(wait);
      continue;
    }
    const launch=/^pengu:launch:(\d+)$/.exec(name);
    if(launch){
      imports[name]=(...args)=>start(ptr=>guest(launch[1],ptr,args));
      continue;
    }
    const port=/^pengu:host:(\d+):(.+)$/.exec(name);
    if(!port)continue;
    const fn=imports[port[2]],type=Number(port[1]);
    if(typeof fn!=='function')throw Error('Missing async Wasm import: '+port[2]);
    imports[name]=(...args)=>start(async ptr=>complete(ptr,type,await fn(...args)));
  }
}
