import {readFileSync} from 'node:fs';
import {endianness} from 'node:os';
import {resolve} from 'node:path';
import {createPenguWorkerPool} from '../web/workers.mjs';
import {loadPenguModule} from '../web/loader.mjs';
import {project} from './project.mjs';
import {memory} from '../abi.mjs';
import {filePorts,mathPorts} from './files.mjs';
import {sqlite} from './sqlite/index.mjs';
import {systemPorts} from './system.mjs';
import {streams} from './streams.mjs';
import {compression} from './compression.mjs';
import {channels} from './channel.mjs';
import {jsonPorts} from './json.mjs';
import {processPorts} from './process.mjs';

// These capabilities are only connected for an explicit local Node run.
// Browser loads and the plain Wasm loader never acquire a process or disk port.
export async function nodeProgram(path,options={}){
  if(endianness()!=='LE')throw Error('Little-endian host required');
  const proj=project(options.base||process.cwd(),options.compiler);
  const output=resolve(proj.base,options.out??'dist');
  const log=options.log??console.log;
  let api;
  const mem=memory(()=>api);
  const databases=sqlite(mem),files=streams(mem,proj.base);
  const system=systemPorts(mem,proj.base),services=channels(mem,proj.base);
  function cleanup(){
    try{services.close();}
    finally{
      try{databases.close();}
      finally{try{files.close();}finally{system.close();}}
    }
  }
  const imports={
    ...system.imports,...services.imports,...jsonPorts(mem),
    SqlitePort_request:databases.request,
    StreamPort_request:files.request,
    ZlibPort_request:compression(mem),
    ...filePorts(mem,proj,output,log),
    ...mathPorts(),
    ...processPorts(mem,proj.base,options.args??[]),
    ...options.imports?.(mem)
  };
  try{
    let bytes=path;
    if(!(path instanceof WebAssembly.Module)){
      if(path.endsWith('.wasm'))bytes=readFileSync(path);
      else bytes=(options.code?project(options.code,proj.compiler):proj).compile(path);
    }
    const runtime=await loadPenguModule(bytes,undefined,{
      log,imports,createWorkers:createPenguWorkerPool,bind:exports=>{api=exports;}
    });
    function close(){
      try{runtime.dispose();}finally{cleanup();}
    }
    return {...runtime,mem,close};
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
