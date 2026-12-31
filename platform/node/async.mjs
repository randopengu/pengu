import {constants} from 'node:fs';
import {readFile,writeFile,open,unlink,symlink,appendFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setImmediate as immediate,setTimeout as delay} from 'node:timers/promises';
import {ProgramExit} from './system.mjs';
import {promisePorts} from './promises.mjs';

export function asyncPorts(mem,base){
  const path=p=>resolve(base,mem.string(p));
  const handles=new Map();
  let last=0;
  async function start(p,flags,mode){
    const file=await open(path(p),flags,mode);
    handles.set(++last,file);
    return last;
  }
  function handle(id){
    const file=handles.get(id);
    if(!file)throw Error('file closed');
    return file;
  }
  return {
    NodeAsync_openRef:(p,f,m)=>start(p,mem.string(f),m),
    NodeAsync_openBitsRef:start,
    async NodeAsync_appendText(id,p){await handle(id).appendFile(mem.string(p));},
    async NodeAsync_appendBytes(id,p){await handle(id).appendFile(Buffer.from(mem.view(p)));},
    async NodeAsync_closeFile(id){
      const file=handles.get(id);
      if(!file)return;
      handles.delete(id);
      await file.close();
    },
    NodeAsync_combineFlags:(a,b)=>a|b,
    NodeAsync_fileFlag:p=>constants[mem.string(p)]??0,
    NodeAsync_utf8Bytes:p=>mem.array(Buffer.from(mem.string(p))),
    NodeAsync_byteCount:p=>Buffer.byteLength(mem.string(p)),
    NodeAsync_newBytes:n=>mem.array(Buffer.alloc(n)),
    NodeAsync_writeBytes:(p,t,off)=>{
      const data=mem.view(p);
      const text=mem.string(t);
      if(!Number.isInteger(off)||off<0||off>data.length)throw RangeError('Invalid buffer offset');
      const bytes=Buffer.alloc(Math.min(data.length-off,Buffer.byteLength(text)));
      const count=bytes.write(text,0,'utf8');
      data.set(bytes.subarray(0,count),off);
      return count;
    },
    NodeAsync_turn:()=>Promise.resolve(),
    NodeAsync_reject:p=>Promise.reject(mem.string(p)),
    NodeAsync_sleep:ms=>delay(ms),
    NodeAsync_immediate:()=>immediate(),
    async NodeAsync_readText(p){
      const text=await readFile(path(p),'utf8');
      return mem.encode(text);
    },
    async NodeAsync_createdPath(p){return mem.encode((await mkdir(mem.string(p),{recursive:true}))??'');},
    NodeAsync_removeFile:p=>unlink(mem.string(p)),
    NodeAsync_linkFile:(target,p)=>symlink(mem.string(target),mem.string(p)),
    NodeAsync_appendPath:(p,t)=>appendFile(mem.string(p),mem.string(t),'utf8'),
    NodeAsync_writeText:(p,data)=>writeFile(path(p),mem.string(data),'utf8')
  };
}

// An async Wasm import suspends this invocation. A rejected promise must take
// the same exception path as a Pengu throw, including catch/finally cleanup.
export function suspension(module,imports,mem,getApi){
  function names(section){
    const [data]=WebAssembly.Module.customSections(module,section);
    return new Set(data?new TextDecoder().decode(data).split('\n'):[]);
  }
  const pending=names('pengu.suspending.v1');
  const entries=names('pengu.async.v1');
  function raise(error){
    const exception=getApi()?.__pengu_exception;
    if(error instanceof ProgramExit||!exception)throw error;
    exception.value=mem.encode(String(error?.message??error));
    return 0;
  }
  // A synchronous call into another Pengu module can throw as well. Keep
  // its exception catchable at the call site without converting process.exit.
  for(const {name} of WebAssembly.Module.imports(module)){
    if(pending.has(name)||!/^(?:Json|Node(?:Async|Link|Input|Process|Intl|Timing|Events|Error|Deferred|Child|Text))_/.test(name))continue;
    const fn=imports[name];
    if(typeof fn!=='function')continue;
    imports[name]=(...args)=>{
      try{return fn(...args);}catch(error){return raise(error);}
    };
  }
  if(!pending.size&&!entries.size&&!WebAssembly.Module.imports(module).some(p=>p.name.startsWith('pengu:')))return entries;
  if(!WebAssembly.Suspending||!WebAssembly.promising)
    throw Error('Async Pengu programs require WebAssembly JSPI. Use Node 24 with --experimental-wasm-jspi or a Node release with JSPI enabled.');
  promisePorts(module,imports,mem,getApi);
  const wide=names('pengu.suspending.i64.v1');
  for(const name of pending){
    if(!Object.hasOwn(imports,name)||typeof imports[name]!=='function')
      throw Error('Missing async Wasm import: '+name);
    const fn=imports[name];
    imports[name]=new WebAssembly.Suspending(async(...args)=>{
      try{return await fn(...args);}
      catch(error){
        raise(error);
        return wide.has(name)?0n:0;
      }
    });
  }
  return entries;
}
