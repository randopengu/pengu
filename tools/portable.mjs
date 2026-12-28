#!/usr/bin/env node
// SDK bootstrap. Command selection and option parsing run in Pengu.
import {resolve} from 'node:path';
import {nodeProgram,main} from '../platform/node/host.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {inside,sdk,installed,compileFile} from '../platform/node/project.mjs';
import {ProgramExit} from '../platform/node/system.mjs';
import {loadPenguModule} from '../platform/web/loader.mjs';

// An unbuilt SDK, an edited dependency or a partial rebuild uses the source.
function launcher(){
  const source=resolve(sdk,'platform/node/cli.pg');
  try{
    const meta=JSON.parse(readFileSync(resolve(sdk,'bin/pengu-launch.json'),'utf8'));
    const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
    if(!meta.inputs['platform/node/cli.pg']||!meta.inputs['bin/pengu-compiler.wasm'])return source;
    for(const [name,expected] of Object.entries(meta.inputs)){
      if(hash(readFileSync(inside(sdk,name)))!==expected)return source;
    }
    const bytes=readFileSync(resolve(sdk,'bin/pengu-launch.wasm'));
    if(hash(bytes)===meta.image)return new WebAssembly.Module(bytes);
  }catch(error){
    if(process.env.PENGU_TRACE&&error.code!=='ENOENT')console.error('Pengu CLI cache: '+error.message);
  }
  return source;
}

async function request(path,args){
  const cli=await nodeProgram(path,{code:sdk,args});
  try{return JSON.parse(cli.invoke('Launcher_request'));}finally{cli.close();}
}
async function execute(task){
  if(!task)return;
  const {kind,path,args}=task;
  if(kind==='media')return (await import('../platform/node/media.mjs')).media(task);
  if(kind==='standalone'){
    const app=await loadPenguModule(compileFile(installed(),path));
    try{const result=main(app,args[0]);if(result!==undefined)console.log(String(result));}
    finally{app.dispose();}
    return;
  }
  if(kind!=='program')throw Error('Invalid SDK request');
  const app=await nodeProgram(path,task);
  try{
    const result=main(app,task.entry);
    if(task.print&&result!==undefined)console.log(String(result));
    if(task.stats)console.error(JSON.stringify(app.workerStats));
  }finally{app.close();}
}
try{
  let task=await request(launcher(),process.argv.slice(2));
  if(task?.kind==='delegate')task=await request(task.path,task.args);
  await execute(task);
}catch(error){
  if(error instanceof ProgramExit)process.exitCode=error.status;
  else{
    console.error('Pengu: '+error.message);
    if(process.env.PENGU_TRACE)console.error(error.stack);
    process.exitCode=1;
  }
}
