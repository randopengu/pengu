// A lazy filesystem for the same compiler used by the offline playground.
// Only files in the import graph are opened, even in large workspaces.
import {readFileSync,statSync} from 'node:fs';
import {dirname,isAbsolute,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compileProject,invokeCompiler} from '../web/compiler.mjs';
import {codeUnits} from '../abi.mjs';

export const sdk=fileURLToPath(new URL('../../',import.meta.url));
export const installed=()=>new WebAssembly.Module(readFileSync(resolve(sdk,'bin/pengu-compiler.wasm')));
export function inside(base,path) {
  const file=resolve(base,path),sub=relative(base,file);
  if(sub==='..'||sub.startsWith('..'+sep)||isAbsolute(sub))
    throw Error('Path outside '+base+': '+path);
  return file;
}
const posix=path=>path.split(sep).join('/');
function location(base,name){
  if(name==='pengu:media')return resolve(sdk,'platform/media/media.pg');
  if(name.startsWith('pengu:runtime/'))return inside(resolve(sdk,'compiler/runtime'),name.slice(14));
  if(name.startsWith('packages/'))return inside(resolve(sdk,'language/packages'),name.slice(9));
  return inside(base,name);
}
export function project(base,compiler){
  base=resolve(base);
  const module=()=>compiler??=installed();
  function compile(path,target='wasm',ownership=false,system=false,source){
    const entry=posix(relative(base,inside(base,path)));
    const files=new Proxy(Object.create(null),{
      getOwnPropertyDescriptor(_,name){
        if(name===entry&&source!==undefined)return {configurable:true,enumerable:true};
        if(typeof name!=='string'||!/[.]pg[lx]?$/.test(name)&&name!=='pengu:media')return;
        if(statSync(location(base,name),{throwIfNoEntry:false})?.isFile())
          return {configurable:true,enumerable:true};
      },
      get(_,name){return name===entry&&source!==undefined?source:readFileSync(location(base,name),'utf8');}
    });
    return compileProject(module(),files,entry,{target,ownership,system});
  }
  return {
    base,get compiler(){return module();},compile,
    compileSource:(path,source)=>compile(path,'wasm',false,false,source),
    bytes(path,bytecode=false){
      return compile(path,bytecode?'bytecode':'wasm');
    },
    schema(path){
      const text=readFileSync(inside(base,path),'utf8');
      return invokeCompiler(module(),'schema',[codeUnits(text)]);
    }
  };
}
export function compileFile(module,file,target='wasm'){
  return project(dirname(file),module).compile(file,target);
}
