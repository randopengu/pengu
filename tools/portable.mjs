#!/usr/bin/env node
// SDK bootstrap. Command selection and option parsing run in Pengu.
// Direct `wasm FILE.pg OUT.wasm` uses only the minimal compiler FS entry.
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {compileFile,inside,installed,sdk} from '../platform/node/project.mjs';

function emitWasm(file,dest){
  if(!dest||statSync(dest,{throwIfNoEntry:false})?.isDirectory())
    throw Error('Expected an output filename');
  const src=resolve(file);
  if(statSync(dest,{throwIfNoEntry:false})?.isFile()&&realpathSync(src)===realpathSync(dest))
    throw Error('Choose an output distinct from the source');
  const data=compileFile(installed(),src);
  const target=resolve(dest),dir=dirname(target);
  mkdirSync(dir,{recursive:true});
  const tmp=mkdtempSync(join(dir,'pengu-')),out=join(tmp,'output');
  try{writeFileSync(out,data);renameSync(out,target);}
  finally{rmSync(tmp,{recursive:true,force:true});}
}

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
  const {nodeProgram}=await import('../platform/node/host.mjs');
  const cli=await nodeProgram(path,{code:sdk,args});
  try{return JSON.parse(cli.invoke('Launcher_request'));}finally{cli.close();}
}
async function execute(task){
  if(!task)return;
  const {kind,path,args}=task;
  if(kind==='media')return (await import('../platform/node/media.mjs')).media(task);
  if(kind==='standalone'){
    const [{loadPenguModule},{main}]=await Promise.all([
      import('../platform/web/loader.mjs'),
      import('../platform/node/host.mjs')
    ]);
    const app=await loadPenguModule(compileFile(installed(),path));
    try{const result=main(app,args[0]);if(result!==undefined)console.log(String(result));}
    finally{app.dispose();}
    return;
  }
  if(kind!=='program')throw Error('Invalid SDK request');
  const {nodeProgram,main}=await import('../platform/node/host.mjs');
  // Keep the guest alive through the actual Node exit event. A shared
  // registration list preserves order across dynamically imported modules.
  const exits=new Set();
  function onExit(run){exits.add(run);return ()=>exits.delete(run);}
  const app=await nodeProgram(path,{...task,onExit});
  try{
    const result=await main(app,task.entry);
    await app.drain();
    if(task.print&&result!==undefined)console.log(String(result));
    if(task.stats)console.error(JSON.stringify(app.workerStats));
  }finally{
    if(!exits.size)app.close();
    else process.once('exit',()=>{
      try{for(const run of [...exits])run();}
      finally{app.close();}
    });
  }
}
try{
  const argv=process.argv.slice(2);
  const direct=argv[0]==='--installed'?argv.slice(1):argv;
  if(direct.length===3&&direct[0]==='wasm'&&direct[2]!=='--simd'){
    emitWasm(direct[1],direct[2]);
  }else{
    let task=await request(launcher(),argv);
    if(task?.kind==='delegate')task=await request(task.path,task.args);
    await execute(task);
  }
}catch(error){
  if(error?.name==='ProgramExit'&&Number.isInteger(error.status))process.exitCode=error.status;
  else{
    console.error('Pengu: '+error.message);
    if(process.env.PENGU_TRACE)console.error(error.stack);
    process.exitCode=1;
  }
}
