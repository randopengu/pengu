// A subscription names a synchronous, argument-free Pengu export. When a
// JSPI call is suspended, V8 executes the event on a separate Wasm stack.
// Preserve both error flags around that invocation.
export function inputPorts(mem,invoke,stream=()=>process.stdin){
  const listeners=[];
  let initialRaw,referenced=false,failure;
  function off(i){
    const {input,run}=listeners[i];
    input.removeListener('readable',run);
    listeners.splice(i,1);
  }
  function close(){
    while(listeners.length)off(listeners.length-1);
    if(initialRaw!==undefined){
      stream().setRawMode(initialRaw);
      initialRaw=undefined;
    }
    if(referenced){stream().unref();referenced=false;}
    if(failure)throw failure;
  }
  function onReadable(entry){
    const input=stream();
    const run=()=>{
      try{invoke(entry);}
      catch(error){
        failure=error;
        while(listeners.length)off(listeners.length-1);
      }
    };
    listeners.push({entry,input,run});
    input.on('readable',run);
  }
  return {close,imports:{
    NodeInput_utf8:()=>{stream().setEncoding('utf8');},
    NodeInput_raw:flag=>{
      const input=stream();
      const previous=!!input.isRaw;
      input.setRawMode(!!flag);
      initialRaw??=previous;
    },
    NodeInput_ref:()=>{stream().ref();referenced=true;},
    NodeInput_unref:()=>{stream().unref();referenced=false;},
    NodeInput_onReadable:p=>onReadable(mem.string(p)),
    NodeInput_offReadable:p=>{
      const entry=mem.string(p);
      const i=listeners.findLastIndex(l=>l.entry===entry);
      if(i>=0)off(i);
    },
    NodeInput_chunk:()=>{
      const chunk=stream().read();
      if(chunk===null)return mem.array([]);
      if(typeof chunk!=='string')throw Error('Use UTF-8 encoding before reading text');
      return mem.array([mem.encode(chunk)]);
    }
  }};
}

export function dispatch(api,pending,mem,name){
  const fn=api[name];
  if(name.startsWith('__')||typeof fn!=='function'||fn.length||pending.has(name))
    throw Error('Invalid Pengu event handler: '+name);
  return invoke(api,mem,fn,[]);
}

export function callback(api,mem,site,...args){
  const fn=api['__pengu_callback:'+site];
  if(typeof fn!=='function'||fn.length!==args.length)throw Error('Invalid Pengu callback: '+site);
  return invoke(api,mem,fn,args);
}

function invoke(api,mem,fn,args){
  const fault=api.__pengu_fault,exception=api.__pengu_exception;
  const previous=fault?.value,saved=exception?.value;
  if(fault)fault.value=0;
  if(exception)exception.value=0;
  try{
    const result=fn(...args);
    if(exception?.value)throw Error(mem.string(exception.value));
    return result;
  }
  catch(error){
    if(error instanceof WebAssembly.RuntimeError&&exception?.value)
      throw Error(mem.string(exception.value),{cause:error});
    throw error;
  }finally{
    if(fault)fault.value=previous;
    if(exception)exception.value=saved;
  }
}
