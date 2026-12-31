import { createRequire, isBuiltin } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Only public class exports of direct package dependencies. Guest code never
// receives a module namespace, a loader, or a constructor function.
export function externalPorts(mem, save, value, invoke) {
  const classes = new Map(),commands=new WeakSet(),pendingHooks=new Map();
  let nextHook=1
  const manifest = resolve('package.json')
  const load = createRequire(manifest)
  let dependencies
  function constructor(pkg, key) {
    const name = mem.string(pkg),
      member = mem.string(key)
    const root = /^((?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*)(?:\/[\w-][\w.-]*)*$/i.exec(name)?.[1]
    if (!root || isBuiltin(name) || !/^[A-Za-z_$][\w$]*$/.test(member))
      throw TypeError('Expected a named package class')
    const id = name + ':' + member
    if (classes.has(id)) return classes.get(id)
    dependencies ??= JSON.parse(readFileSync(manifest, 'utf8')).dependencies ?? {}
    if (!Object.hasOwn(dependencies, root)) throw TypeError('Undeclared Node dependency ' + name)
    const exports = load(name)
    const ctor = Object.hasOwn(exports, member) ? exports[member] : undefined
    if (typeof ctor !== 'function' || !ctor.prototype) throw TypeError('Missing Node class ' + id)
    classes.set(id, ctor)
    return ctor
  }
  return {
    NodeExternal_make: (pkg, key, args) => {
      const object=Reflect.construct(constructor(pkg,key),Array.from(mem.view(args),value));
      if(['commander','@commander-js/extra-typings'].includes(mem.string(pkg))&&mem.string(key)==='Command')commands.add(object);
      return save(object);
    },
    NodeExternal_commandHelp:(id,sortSubcommands,sortOptions,compare)=>{
      const command=value(id);
      if(!commands.has(command))throw TypeError('Expected a constructed Commander Command');
      return save(command.configureHelp({sortSubcommands:!!sortSubcommands,sortOptions:!!sortOptions,
        compareOptions:(a,b)=>invoke('NodeExternal_commandHelp:3',compare,save(a),save(b))}));
    },
    NodeExternal_commandRegister:(id,event,fn)=>{
      const command=value(id),name=mem.string(event);
      if(!commands.has(command)||!['preAction','postAction','action'].includes(name))throw TypeError('Unsupported Commander callback');
      const fire=cmd=>new Promise((resolve,reject)=>{
        const token=nextHook++;
        pendingHooks.set(token,{resolve,reject});
        try{invoke('NodeExternal_commandRegister:2',fn,save(cmd),token);}
        catch(error){pendingHooks.delete(token);reject(error);}
      });
      if(name==='action')command.action(()=>fire(command));
      else command.hook(name,cmd=>fire(cmd));
      return save(command);
    },
    NodeExternal_finishHook:(token,failed,reason)=>{
      const pending=pendingHooks.get(token);
      if(!pending)throw Error('Commander callback already settled');
      pendingHooks.delete(token);
      if(failed)pending.reject(value(reason));else pending.resolve();
    },
    NodeExternal_parseCommand:async(id,args,fromUser)=>{
      const command=value(id);
      if(!commands.has(command))throw TypeError('Expected a constructed Commander Command');
      return save(await command.parseAsync(mem.strings(args),{from:fromUser?'user':'node'}));
    },
    NodeExternal_commandCall:(id,key,args)=>{
      const command=value(id),name=mem.string(key),values=Array.from(mem.view(args),value);
      if(!commands.has(command))throw TypeError('Expected a constructed Commander Command');
      const strings=values.every(v=>typeof v==='string');
      const valid=(name==='enablePositionalOptions'&&values.length<=1&&values.every(v=>typeof v==='boolean'))||
        (['name','description','version'].includes(name)&&values.length===1&&strings)||
        (['option','requiredOption'].includes(name)&&values.length>=1&&values.length<=2&&strings)||
        (['helpInformation','name','description','version'].includes(name)&&!values.length);
      if(!valid)throw TypeError('Unsupported Commander method or arguments '+name);
      const result=Reflect.apply(command[name],command,values);
      if(result!==command&&typeof result!=='string')throw TypeError('Unsupported Commander result');
      return save(result);
    },
    NodeExternal_test: (id, pkg, key) => +(value(id) instanceof constructor(pkg, key)),
    NodeExternal_read: (id, key) => save(Reflect.get(value(id), mem.string(key))),
  }
}
