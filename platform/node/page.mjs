// Runs in a Playwright page or in a dedicated browser worker. All input,
// program names and call sequences are provided by the Pengu caller.
export async function runtime([op,p]){
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const script=s=>'data:text/javascript;charset=utf-8,'+encodeURIComponent(s);
  const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',v)),
    n=>n.toString(16).padStart(2,'0')).join('');
  if(op==='moduleWorker'){
    const w=new Worker(new URL(p,location.href),{type:'module'});
    try{
      return await new Promise((ok,fail)=>{
        w.onmessage=event=>ok(event.data);
        w.onerror=e=>fail(Error(e.message));
      });
    }finally{w.terminate();}
  }
  if(op==='worker'){
    const src='onmessage=e=>('+runtime+')(e.data).then(result=>postMessage(result),e=>postMessage({error:e.message}))';
    const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
    const w=new Worker(url);
    try{
      return await new Promise((ok,fail)=>{
        w.onmessage=event=>ok(event.data);
        w.onerror=e=>fail(Error(e.message));
        w.postMessage(p);
      });
    }finally{w.terminate();URL.revokeObjectURL(url);}
  }
  if(op==='mount'){
    const {loadPenguModule}=await import(new URL(p.js,location.href));
    const app=await loadPenguModule(await (await fetch(p.wasm)).arrayBuffer());
    app.reactive.createInstance(p.name,document.querySelector(p.selector));
    return;
  }
  if(op==='calls'){
    const {loadPenguModule}=await import(script(p.js));
    const app=await loadPenguModule(bytes(p.wasm));
    try{
      const calls=p.calls.map(([key,...args])=>{
        try{return {value:app.exports[key](...args)};}catch(e){return {error:e.message};}
      });
      return {calls,stats:app.workerStats};
    }finally{app.dispose();}
  }
  if(op==='compiler'){
    const {compileProject}=await import(script(p.host));
    globalThis.penguCompiler={compileProject,module:await WebAssembly.compile(bytes(p.compiler))};
    return;
  }
  if(op==='compile'){
    const ctx=globalThis.penguCompiler;
    let out;
    try{out=ctx.compileProject(ctx.module,p.sources,p.entry,{target:p.target});}
    catch(e){return {error:e.message,code:e.code};}
    const data=p.target==='bytecode'?new TextEncoder().encode(JSON.stringify(out)+'\n'):out;
    const result={size:data.length,hash:await hash(data)};
    if(p.target!=='bytecode'){
      const mod=await WebAssembly.compile(data);
      if(p.install)ctx.module=mod;
      result.imports=WebAssembly.Module.imports(mod);
      if(p.calls?.length){
        const inst=await WebAssembly.instantiate(mod,{});
        result.calls=p.calls.map(key=>inst.exports[key]());
      }
    }
    return result;
  }
  if(op==='capture'){
    const host=globalThis[p.name],events=[];
    let words,offset=0;
    for(const [method,input,save] of p.commands){
      const value=host[method](...input);
      if(!save){events.push(value);continue;}
      words??=new Int32Array(value.length*p.count);
      words.set(value,offset);offset+=value.length;
    }
    const gl=document.querySelector(p.canvas).getContext('webgl2');
    // Complete the submitted draws inside the capture before closing the page.
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
    if(gl.isContextLost())throw Error('WebGL context lost during capture');
    return {events,offset,error:gl.getError(),hash:await hash(words),tail:Array.from(words.subarray(-p.tail))};
  }
  throw Error('Unknown page operation '+op);
}
