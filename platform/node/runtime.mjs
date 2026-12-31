import {terminalPorts} from './terminal.mjs';
import pathApi,{join,resolve} from 'node:path';
import {realpathSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {homedir,userInfo} from 'node:os';

// The guest sees its executable and module, without the SDK's own options.
// Process.args keeps the original Pengu convention (guest arguments only).
export function runtimePorts(mem,path,args,invoke){
  const {encode,string,array}=mem;
  const script=typeof path==='string'?resolve(path):'';
  return {
    ...terminalPorts(mem),
    NodeProcess_destroyed:error=>+(error?process.stderr:process.stdout).destroyed,
    NodeProcess_versionText:key=>encode(Object.hasOwn(process.versions,string(key))?process.versions[string(key)]:''),
    NodeProcess_now:()=>Date.now(),
    NodeProcess_random:()=>Math.random(),
    NodeProcess_randomUUID:()=>encode(randomUUID()),
    NodeProcess_home:()=>encode(homedir()),
    NodeProcess_pathText:(mode,op,args)=>{
      const api=[pathApi,pathApi.posix,pathApi.win32][mode];
      const name=['join','resolve','normalize','dirname','basename','extname','relative'][op];
      if(!api||!name)throw TypeError('Unknown path operation');
      return encode(api[name](...mem.strings(args)));
    },
    NodeProcess_absolute:(mode,p)=>+[pathApi,pathApi.posix,pathApi.win32][mode].isAbsolute(string(p)),
    NodeProcess_joinPath:parts=>encode(join(...mem.strings(parts))),
    NodeProcess_normalize:(text,form)=>encode(string(text).normalize(string(form))),
    NodeProcess_runtimeType:part=>encode(part===0?typeof process:part===1?typeof process.versions:typeof process.versions.node),
    NodeProcess_readUser(make){
      const {username,homedir,shell,uid,gid}=userInfo();
      const fields=shell===null?[username,homedir]:[username,homedir,shell];
      return invoke('NodeProcess_readUser:0',make,array(fields.map(encode)),uid,gid);
    },
    NodeProcess_execArgv:()=>array(process.execArgv.map(encode)),
    NodeProcess_argv:()=>array([process.execPath,script,...args].map(encode)),
    NodeProcess_requireNoBun:()=>{
      if(typeof globalThis.Bun!=='undefined')throw Error('This Node build requires an environment without Bun');
    },
    NodeProcess_cwd:()=>encode(process.cwd()),
    NodeProcess_cwdType:()=>encode(typeof process.cwd),
    NodeProcess_realPathType:()=>encode(typeof realpathSync),
    NodeProcess_realPathResult:p=>{
      const file=string(p);
      let value;
      try{value=realpathSync(file);}
      catch(error){return array([encode(error.message),encode('')]);}
      return array([encode(''),encode(value)]);
    },
    NodeProcess_resolvePath:path=>encode(resolve(string(path))),
    NodeProcess_pid:()=>process.pid,
    NodeProcess_isTTY:stream=>+!![process.stdin,process.stdout,process.stderr][stream]?.isTTY,
    NodeProcess_envDefined:key=>+Object.hasOwn(process.env,string(key)),
    NodeProcess_setEnv:(key,value)=>{process.env[string(key)]=string(value);},
    NodeProcess_deleteEnv:key=>+(delete process.env[string(key)]),
    NodeProcess_write:(error,text)=>+(error?process.stderr:process.stdout).write(string(text)),
    NodeProcess_setExitCode:code=>{process.exitCode=code;},
    NodeProcess_clearExitCode:()=>{process.exitCode=undefined;},
    NodeProcess_hasExitCode:()=>+(process.exitCode!==undefined),
    NodeProcess_exitCode:()=>process.exitCode??0
  };
}
