// Classic workers run the same compiler on file URLs and over HTTP.
let compiler, original, inputs, editorModule;
const digest=async bytes=>Array.from(new Uint8Array(
  await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
async function install({image,files,editor}){
  original=Uint8Array.from(atob(image),c=>c.charCodeAt(0));
  inputs=files;editorModule=editor;compiler=await WebAssembly.compile(original);
  postMessage({type:'ready',bytes:original.length,hash:await digest(original)});
}
async function rebuild({call,mem}){
  const binary=compileProject(compiler,{...inputs.compiler,...inputs.runtime},'main.pg');
  call('Editor_match',mem.array(original),mem.array(binary));
  compiler=await WebAssembly.compile(binary);
  postMessage({type:'rebuilt',bytes:binary.length,hash:await digest(binary),
               imports:WebAssembly.Module.imports(compiler).length});
}
async function run(source,editor){
  const files={...inputs.runtime,...inputs.packages,'main.pg':source};
  const binary=compileProject(compiler,files,'main.pg',{context:false});
  const limit=editor.call('Editor_outputLimit');
  let output='';
  const runtime=await loadPenguModule(binary,null,{
    log:line=>{if(output.length<limit)output+=(String(line)+'\n').slice(0,limit-output.length);}
  });
  try{
    const api=runtime.instance.exports,keys=Object.keys(api),mem=editor.mem;
    const name=editor.text('Editor_entry',mem.array(keys.map(mem.encode)),mem.array(keys.map(k=>api[k].length??-1)));
    const result=runtime.invoke(name);
    const value=result===undefined?'void':String(result);
    postMessage({type:'result',name,output,value,binary},[binary.buffer]);
  }finally{runtime.dispose();}
}
self.onmessage=async({data})=>{
  let editor;
  try{
    if(data.type==='init')return await install(data);
    editor=bindPengu(editorModule);
    if(data.type==='rebuild')await rebuild(editor);
    await run(data.source,editor);
  }catch(err){
    const where=editor&&err.unit===0&&Number.isInteger(err.offset)?
      editor.text('Editor_location',data.source,err.offset):'';
    postMessage({type:'error',message:err.message||String(err),where});
  }
};
