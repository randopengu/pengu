// Host primitives for inspecting WebAssembly modules from a Pengu process.
// Inputs and offsets are supplied by the caller. No source strings are evaluated.
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {threadId} from 'node:worker_threads';

let module,app,callbacks;
const load=path=>new WebAssembly.Module(readFileSync(path));
const read=()=>app.exports.memory.buffer;
const types={i8:Int8Array,u8:Uint8Array,i32:Int32Array,f32:Float32Array,f64:Float64Array};
const result=value=>typeof value==='bigint'?String(value):value;
export async function close(){await app?.dispose?.();app=null;}
export default async function wasm(method,args){
  switch(method){
    case 'module': module=load(args);return WebAssembly.Module.imports(module);
    case 'compiler':{
      const {invokeCompiler}=await import('../web/compiler.mjs');
      return invokeCompiler(module,args[0],args[1]);
    }
    case 'exports':return WebAssembly.Module.exports(module);
    case 'callbacks':callbacks=new WebAssembly.Instance(load(args)).exports;return;
    case 'open':{
      await close();
      const [file,workers,bindings]=args;
      if(!file){app=new WebAssembly.Instance(module);return;}
      const {loadPenguModule}=await import(pathToFileURL(file));
      const imports=Object.fromEntries(Object.entries(bindings).map(([k,name])=>[k,(...values)=>callbacks[name](...values)]));
      app=await loadPenguModule(module,undefined,{imports,workers:workers<0?undefined:workers,log(){}});
      return;
    }
    case 'host':{
      await close();
      const {open}=await import(pathToFileURL(args[0]));
      const guest=await open(...args.slice(1));
      app={exports:guest.exports,dispose:()=>guest.close()};
      return;
    }
    case 'size':return read().byteLength;
    case 'save':{
      const [path,start,bytes,append]=args;
      writeFileSync(path,new Uint8Array(read(),start,bytes),{flag:append?'a':'wx'});
      return;
    }
    case 'stats':return {...app.workerStats,threadId};
    case 'call':return result(app.exports[args[0]](...args[1]));
    case 'invoke':return result(app.invoke(args[0],...args[1]));
    case 'read':return Array.from(new types[args[0]](read(),args[1],args[2]));
    case 'write':new types[args[0]](read(),args[1],args[2].length).set(args[2]);return;
    case 'reduce':{
      const [data,count,key,context]=args;
      const fn=key?callbacks[key]:Object;
      let calls=0;
      const value=await app.parallelMapReduce(data,x=>{calls++;return fn(x,context);},count);
      return {value,calls};
    }
    default:throw Error('Unknown module operation: '+method);
  }
}
