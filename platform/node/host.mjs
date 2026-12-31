import {anyPorts} from "./any.mjs";
import {asyncPorts,suspension} from './async.mjs';
import {runtimePorts} from './runtime.mjs';
import {moduleGraph,modulePorts} from './modules.mjs';
import {timingPorts} from './timing.mjs';
import {inputPorts,dispatch,callback} from './input.mjs';
import {eventPorts} from './process-events.mjs';
import {deferredPorts} from './deferred.mjs';
import {childPorts} from './child.mjs';
import {intlPorts} from './intl.mjs';

import {readFileSync} from 'node:fs';
import {endianness} from 'node:os';
import {resolve} from 'node:path';
import {loadPenguModule} from '../web/loader.mjs';
import {memory} from '../abi.mjs';

// Adapters are loaded only when the module imports their host capability.
// Browser loads and the plain Wasm loader never acquire a process or disk port.
async function resolveModule(path,base,options){
  if(path instanceof WebAssembly.Module)return {module:path,proj:null};
  if(typeof path==='string'&&path.endsWith('.wasm')){
    return {module:new WebAssembly.Module(readFileSync(path)),proj:null};
  }
  const {project}=await import('./project.mjs');
  const proj=project(base,options.compiler);
  const src=options.code?project(options.code,proj.compiler):proj;
  return {module:new WebAssembly.Module(src.compile(path)),proj};
}

export async function nodeProgram(path,options={}){
  if(endianness()!=='LE')throw Error('Little-endian host required');
  const base=resolve(options.base||process.cwd());
  const output=resolve(base,options.out??'dist');
  const log=options.log??console.log;
  const {module,proj:initial}=await resolveModule(path,base,options);
  const names=WebAssembly.Module.imports(module).map(item=>item.name);
  const has=re=>names.some(name=>re.test(name));
  const needs={
    system:has(/^(?:Path|Fs|System|StdioPort)_/),
    service:has(/^Service_/),
    json:has(/^Json_/)||names.includes('Fs_createJson'),
    sqlite:names.includes('SqlitePort_request'),
    stream:names.includes('StreamPort_request'),
    zlib:names.includes('ZlibPort_request'),
    file:has(/^(?:IO|Codec|Project|WasmTarget)_/),
    math:has(/^MathLib_/),
    proc:has(/^(?:Process|Bytes|Records|Digest)_/),
    tasks:has(/^(?:Task|Atomic)Port_request$/),
    workers:names.includes('__pengu_dispatch')
  };
  let api,asyncEntries;
  const mem=memory(()=>api);
  const graph=options.graph??moduleGraph(path,options,nodeProgram);
  const input=inputPorts(mem,name=>dispatch(api,asyncEntries,mem,name));
  const events=eventPorts(mem,(...args)=>callback(api,mem,...args),graph.events,options.emitter);
  const deferred=deferredPorts(mem,(...args)=>callback(api,mem,...args),graph.events);
  const children=childPorts(mem,(...args)=>callback(api,mem,...args),graph.events);
  const closers=[children,deferred,events,input,...(options.graph?[]:[graph])].map(r=>()=>r.close());
  function cleanup(){
    let failure;
    for(let i=closers.length-1;i>=0;i--){
      try{closers[i]();}catch(error){failure??=error;}
    }
    closers.length=0;
    if(failure)throw failure;
  }
  try{
    const load=(needed,spec)=>needed?import(spec):null;
    const [sysMod,svcMod,jsonMod,sqlMod,strMod,zlibMod,fileMod,procMod,wrkMod,projMod]=await Promise.all([
      load(needs.system,'./system.mjs'),
      load(needs.service,'./channel.mjs'),
      load(needs.json,'./json.mjs'),
      load(needs.sqlite,'./sqlite/index.mjs'),
      load(needs.stream,'./streams.mjs'),
      load(needs.zlib,'./compression.mjs'),
      load(needs.file||needs.math,'./files.mjs'),
      load(needs.proc,'./process.mjs'),
      load(needs.workers,'../web/workers.mjs'),
      load(needs.file&&!initial,'./project.mjs')
    ]);
    const imports={
      ...runtimePorts(mem,options.scriptPath??path,options.args??[],(...args)=>callback(api,mem,...args)),
      ...asyncPorts(mem,base),
      ...deferred.imports,
      ...children.imports,
      NodePlatform_requireOS(tag){
        const expected=tag===1?'darwin':tag===2?'win32':null;
        if(process.platform!==expected)throw Error('Expected platform '+expected+', got '+process.platform);
      },
      ...timingPorts(mem),
      ...input.imports,...events.imports,...intlPorts(mem),...anyPorts(mem,events.values),
    };
    if(sysMod){const s=sysMod.systemPorts(mem,base);closers.push(s.close);Object.assign(imports,s.imports);}
    if(svcMod){const s=svcMod.channels(mem,base);closers.push(s.close);Object.assign(imports,s.imports);}
    if(jsonMod)Object.assign(imports,jsonMod.jsonPorts(mem,base));
    if(sqlMod){const d=sqlMod.sqlite(mem);closers.push(d.close);imports.SqlitePort_request=d.request;}
    if(strMod){const f=strMod.streams(mem,base);closers.push(f.close);imports.StreamPort_request=f.request;}
    if(zlibMod)imports.ZlibPort_request=zlibMod.compression(mem);
    if(fileMod){
      if(needs.file){
        const proj=initial??projMod.project(base,options.compiler);
        Object.assign(imports,fileMod.filePorts(mem,proj,output,log));
      }
      if(needs.math)Object.assign(imports,fileMod.mathPorts());
    }
    if(procMod)Object.assign(imports,procMod.processPorts(mem,base,options.args??[]));
    if(needs.tasks){
      const {threads}=await import('./threads.mjs');
      const t=threads(mem,module,base,options.threadGroup);
      closers.push(t.close);Object.assign(imports,t.imports);
    }
    if(options.imports)Object.assign(imports,options.imports(mem));
    Object.assign(imports,modulePorts(module,graph,mem,options.parents??[]));
    asyncEntries=suspension(module,imports,mem,()=>api);
    const runtime=await loadPenguModule(module,undefined,{
      log,imports,asyncEntries,createWorkers:wrkMod?.createPenguWorkerPool,bind:exports=>{api=exports;}
    });
    function close(){
      try{runtime.dispose();}finally{cleanup();}
    }
    return {...runtime,mem,close,drain:graph.events.drain};
  }catch(error){
    cleanup();
    throw error;
  }
}

export function main(app,name){
  const api=app.exports;
  const matches=Object.keys(api).filter(k=>k.endsWith('_main')&&typeof api[k]==='function');
  if(!name&&matches.length===1)name=matches[0];
  if(!name||typeof api[name]!=='function'||name.startsWith('__')||app.instance.exports[name].length)
    throw Error('Select a zero-argument entry, for example Hello_main. Found '+matches.join(', '));
  return app.invoke(name);
}
