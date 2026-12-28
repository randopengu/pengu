// WebAssembly I/O only. The Pengu compiler requests each file and owns
// import resolution, traversal, budgets, target selection and diagnostics.
import {bindPengu} from '../abi.mjs';

function output(api,pointer,graph,context=true){
  const words=api.mem.view(pointer);
  if(words[0]===-1){
    const [,code,unit,offset,expected,actual]=words;
    const message=graph===undefined?'Pengu compilation failed ('+code+')':
      api.text('Link_diagnostic',graph,pointer,context);
    throw Object.assign(Error(message),{code,unit,offset,expected,actual});
  }
  return words;
}
export function invokeCompiler(module,method,inputs){
  const api=bindPengu(module);
  const arg=value=>Array.isArray(value)?api.mem.array(value.map(arg)):value;
  return Array.from(output(api,api.call('Compiler_'+method,...inputs.map(arg))));
}
export function compileProject(module,files,entry,options={}){
  const {target='wasm',ownership=false,system=false}=options;
  const api=bindPengu(module);
  const graph=api.call('Projects_begin',entry,target,ownership,system);
  for(;;){
    const path=api.text('Projects_next',graph);
    if(!path)break;
    if(Object.hasOwn(files,path))api.call('Projects_supply',graph,files[path]);
    else api.call('Projects_missing',graph);
  }
  const words=output(api,api.call('Link_finish',graph),graph,options.context);
  return target==='bytecode'?Array.from(words):Uint8Array.from(words);
}
