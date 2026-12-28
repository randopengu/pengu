import {openSync,closeSync,fstatSync} from 'node:fs';
import {project} from './project.mjs';
import {Ranges} from './file-workers.mjs';
import {readAll} from './files.mjs';
import {memory} from '../abi.mjs';

export function open(root,file,threads=1,entry='main.pg',worker='jobs.pg'){
  const {compile:build}=project(root);
  if(!Number.isInteger(threads)||threads<1||threads>64)throw new RangeError('Invalid thread count');
  const module=new WebAssembly.Module(build(entry));
  const kernel=new WebAssembly.Module(build(worker));
  const fd=openSync(file,'r');
  const stat=fstatSync(fd);
  let pool, api;
  const {view,string}=memory(()=>api);
  const env={
    IO_size:()=>stat.size,
    IO_check:(ok,p)=>{if(!ok)throw new Error(string(p));},
    IO_integer:Math.trunc, IO_exp:Math.exp, IO_ln:Math.log,
    IO_sin:Math.sin, IO_cos:Math.cos,
    IO_read:(pos,count,p)=>{
      const a=view(p);
      if(count<0||count>a.byteLength||pos+count>stat.size)throw new RangeError('Invalid read');
      readAll(fd,pos,new Uint8Array(a.buffer,a.byteOffset,count));
    },
    IO_dispatch:(slot,count,x,out)=>env.IO_map(slot,0,count,x,out),
    IO_map:(pos,stride,count,x,out)=>{
      if(!pool){
        pool=new Ranges(fd,kernel,threads);
        pool.ready();
      }
      pool.map(pos,stride,count,view(x,Float64Array),view(out,Float64Array));
    }
  };
  try {
    api=new WebAssembly.Instance(module,{env}).exports;
    api.__pengu_start?.();
  } catch(error) {
    closeSync(fd);
    throw error;
  }
  return {exports:api,async close(){
    try{if(pool)await pool.close();}finally{closeSync(fd);}
  }};
}
