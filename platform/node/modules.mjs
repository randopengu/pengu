import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {project} from './project.mjs';
import {eventQueue} from './process-events.mjs';

// One cache for the entire program, including imports from imported modules.
// Load only Pengu source with the exact digest selected by the compiler.
export function moduleGraph(path,options,instantiate){
  const base=resolve(typeof path==='string'?dirname(path):options.base??process.cwd(),'pengu_modules');
  const files=new Map(),instances=new Map();
  let next=1;
  async function load(key,digest,init,parents){
    const file=resolve(base,digest+'.pg');
    const bytes=await readFile(file);
    if(createHash('sha256').update(bytes).digest('hex')!==digest)
      throw Error('Changed Pengu module: '+key);
    const code=project(base,options.compiler).compileSource(file,bytes.toString('utf8'));
    const app=await instantiate(await WebAssembly.compile(code),{
      ...options,graph,parents:[...parents,key],scriptPath:path
    });
    try{if(init)await app.invoke(init);}
    catch(error){app.close();throw error;}
    const id=next++;
    instances.set(id,app);
    return id;
  }
  function open(name,digest,init,parents){
    if(!/^[0-9a-f]{64}$/.test(digest))throw Error('Unresolved Pengu module: '+name);
    if(parents.includes(name))throw Error('Circular Pengu import: '+name);
    const prior=files.get(name);
    if(prior){
      if(prior.digest!==digest||prior.init!==init)throw Error('Conflicting Pengu module: '+name);
      return prior.pending;
    }
    const pending=load(name,digest,init,parents);
    files.set(name,{pending,digest,init});
    return pending;
  }
  function close(){
    let failure;
    for(const app of [...instances.values()].reverse()){
      try{app.close();}catch(error){failure??=error;}
    }
    instances.clear();
    files.clear();
    if(failure)throw failure;
  }
  const graph={open,close,instances,events:eventQueue(options.onExit)};
  return graph;
}

// Scalar args cross distinct Wasm memories. The public ABI never passes a
// guest pointer to another instance or exposes JavaScript module imports.
export function modulePorts(module,graph,mem,parents){
  const ports={NodeModules_open:(name,digest,init)=>
    graph.open(mem.string(name),mem.string(digest),mem.string(init),parents)};
  for(const {name} of WebAssembly.Module.imports(module)){
    const sig=/^NodeLink_(sync|async)_([vsnb])([snb]*)$/.exec(name);
    if(!sig)continue;
    const [,mode,result,types]=sig;
    ports[name]=(id,entry,...args)=>{
      const app=graph.instances.get(id);
      if(!app||types.length!==args.length)throw Error('Invalid Pengu module call');
      const method=mem.string(entry);
      if(method.startsWith('__'))throw Error('Invalid Pengu module entry');
      const values=args.map((x,i)=>types[i]==='s'?app.mem.encode(mem.string(x)):x);
      const encode=value=>{
        if(result==='v'&&value===undefined)return;
        if(result==='b'&&typeof value==='boolean')return +value;
        if(result==='n'&&typeof value==='number')return value;
        if(result==='s'&&typeof value==='string')return mem.encode(value);
        throw Error('Unexpected Pengu module result: '+method);
      };
      const value=app.invoke(method,...values);
      if(mode==='async')return Promise.resolve(value).then(encode);
      return encode(value);
    };
  }
  return ports;
}
