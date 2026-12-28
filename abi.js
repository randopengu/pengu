// One ABI boundary for command-line tools, plug-ins and worker threads.
// Reacquire the buffer on each access. A guest allocation can grow memory.
export const codeUnits=text=>Array.from({length:text.length},(_,i)=>text.charCodeAt(i));

export function memory(exports) {
  function raw(ptr,Type=Int32Array){
    const buffer=exports().memory.buffer;
    if(!Number.isInteger(ptr)||ptr<4||ptr%4||ptr>buffer.byteLength-4)
      throw new RangeError('Invalid Pengu pointer');
    const n=new DataView(buffer).getInt32(ptr,true);
    const size=Type.BYTES_PER_ELEMENT;
    if(n<0||(ptr+4)%size||n>(buffer.byteLength-ptr-4)/size)
      throw new RangeError('Invalid Pengu span');
    return new Type(buffer,ptr+4,n);
  }
  function view(p,Type=Int32Array){
    return raw(exports().__pengu_view(p),Type);
  }
  function text(words){
    let s='';
    for(let i=0;i<words.length;i+=4096)
      s+=String.fromCharCode(...words.subarray(i,i+4096));
    return s;
  }
  const string=p=>p===0?'':text(raw(p));
  const allocate=(n,width=4)=>exports().__pengu_array(n,width);
  function array(values,Type=Int32Array){
    const src=values.buffer===exports().memory.buffer ? Type.from(values) : values;
    const ptr=exports().__pengu_array(src.length,Type.BYTES_PER_ELEMENT);
    raw(ptr,Type).set(src);
    return ptr;
  }
  const encode=s=>array(codeUnits(s));
  const strings=p=>Array.from(view(p),string);
  function bytes(p){
    const a=view(p);
    return new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
  }
  return {allocate,raw,view,text,string,array,strings,encode,bytes};
}

// A small synchronous bridge for trusted, precompiled page controllers.
// Each instance owns its arena. Use a fresh one for large temporary inputs.
export function bindPengu(module,ports=()=>({})){
  let api;
  const mem=memory(()=>api);
  const imports=ports(mem);
  api=new WebAssembly.Instance(module,{env:imports}).exports;
  api.__pengu_start?.();
  const arg=value=>typeof value==='string'?mem.encode(value):value;
  function call(name,...args){
    try{return api[name](...args.map(arg));}
    catch(error){
      const message=api.__pengu_exception?.value;
      if(message)throw Error(mem.string(message),{cause:error});
      throw error;
    }
  }
  return {call,mem,text:(name,...args)=>mem.string(call(name,...args))};
}
