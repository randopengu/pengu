import {readFileSync,writeFileSync,mkdirSync,readSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {deflateSync} from 'node:zlib';
import {inside,project,sdk} from './project.mjs';

// Exact positioned reads shared by data files and parallel workers.
export function readAll(fd,at,dst){
  if(!Number.isSafeInteger(at)||at<0)throw new RangeError('Invalid offset');
  for(let i=0;i<dst.byteLength;){
    const n=readSync(fd,dst,i,dst.byteLength-i,at+i);
    if(!n)throw new Error('Unexpected end of file');
    i+=n;
  }
}
export function mathPorts(){
  return {
    MathLib_cos:Math.cos, MathLib_sin:Math.sin, MathLib_pow:Math.pow,
    MathLib_exp:Math.exp, MathLib_tanh:Math.tanh, MathLib_intPart:Math.trunc, MathLib_whole:Math.trunc,
    MathLib_round:Math.round, MathLib_ceil:Math.ceil, MathLib_floor:Math.floor
  };
}
export function filePorts(mem,proj,out,log) {
  const {array,view,string,encode,text,bytes}=mem;
  const input=p=>resolve(proj.base,string(p));
  const output=p=>inside(out,string(p));
  function write(p,data){
    const file=output(p);
    mkdirSync(dirname(file),{recursive:true});
    writeFileSync(file,data);
  }
  function words(p){
    const b=readFileSync(input(p));
    if(b.byteLength%4)throw new RangeError('Not a whole number of words');
    return array(new Int32Array(b.buffer,b.byteOffset,b.byteLength/4));
  }
  return {
    IO_bytes:p=>array(readFileSync(input(p))),
    IO_readWords:words,
    IO_text:p=>encode(readFileSync(input(p),'utf8')),
    IO_data:p=>array(readFileSync(output(p))),
    IO_builtText:p=>encode(readFileSync(output(p),'utf8')),
    IO_save:(p,b)=>write(p,Buffer.from(view(b))),
    IO_words:(p,b)=>write(p,bytes(b)),
    IO_saveText:(p,b)=>write(p,text(view(b))),
    IO_writeText:(p,b)=>write(p,string(b)),
    IO_print:p=>log(string(p)),
    IO_check:(ok,p)=>{if(!ok)throw new Error(string(p));},
    IO_utf8:p=>array(Buffer.from(string(p),'utf8')),
    IO_decode:p=>encode(Buffer.from(view(p)).toString('utf8')),
    Codec_deflate:(p,prefix)=>{
      if(prefix<0||prefix>65536)throw new RangeError('Invalid header length');
      const b=deflateSync(bytes(p));
      const result=mem.allocate(prefix+b.length);
      mem.raw(result).set(b,prefix);
      return result;
    },
    Project_entry:(p,bytecode)=>array(project(dirname(input(p)),proj.compiler).bytes(input(p),!!bytecode)),
    WasmTarget_simd:p=>array(project(dirname(input(p)),proj.compiler).compile(input(p),'wasm-simd')),
    Project_compile:(folder,path,bytecode)=>
      array(project(inside(proj.base,string(folder)),proj.compiler).bytes(string(path),!!bytecode)),
    Project_system:(c,p,backend)=>{
      const compiler=string(c)?new WebAssembly.Module(readFileSync(input(c))):proj.compiler;
      return array(project(proj.base,compiler).compile(string(p),backend?'bytecode':'wasm',false,true));
    },
    Project_schema:path=>array(proj.schema(string(path))),
    Project_sdk:path=>encode(readFileSync(inside(sdk,string(path)),'utf8'))
  };
}
