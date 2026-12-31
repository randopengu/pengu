// The same Pengu Session contract drives a device, a replay stream or a canvas.
// A platform may provide just the services used by its selected driver.
export async function loadPenguSession(load,bytes,device={}) {
  const module=bytes instanceof WebAssembly.Module?bytes:await WebAssembly.compile(bytes);
  const imports=Object.create(null);
  for(const {module:ns,name} of WebAssembly.Module.imports(module)){
    if(ns!=='env'||!name.startsWith('Media_'))continue;
    if(/^Media_save(Load|Read|Begin|Write|Commit)$/.test(name)&&!device[name]){
      imports[name]=()=>-1;
      continue;
    }
    imports[name]=device[name]??(()=>{throw Error('Device service unavailable: '+name);});
  }
  const runtime=await load(module,undefined,{imports});
  const api=runtime.exports;
  function words(){
    const p=api.get_Session_game();
    const n=api.Session_frameSize();
    const b=runtime.memory.buffer;
    if(p<4||p%4||p>b.byteLength-4||n<1||n>(b.byteLength-p-4)/4||
       n>new DataView(b).getInt32(p,true))throw RangeError('Invalid session record');
    return new Int32Array(b,p+4,n);
  }
  const session={words};
  for(const [key,value] of Object.entries(api)){
    if(key.startsWith('Session_'))session[key.slice(8)]=value;
  }
  // These entry points accept scalars only. The host reacquires array
  // views with words() after each callback. Never move a live stack.
  const collect=api.__pengu_collect;
  if(collect)for(const name of ['step','advance','pump']){
    const call=session[name];
    if(call)session[name]=(...args)=>{collect();return call(...args);};
  }
  return session;
}
