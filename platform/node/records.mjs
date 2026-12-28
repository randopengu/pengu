// The Pengu module formats a borrowed frame from the Node Wasm session.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {memory} from '../abi.mjs';

export function inspector(folder){
  const read=file=>readFileSync(resolve(folder,file));
  const api=new WebAssembly.Instance(new WebAssembly.Module(read('inspect.wasm'))).exports;
  const mem=memory(()=>api);
  const table=read('frame.schema');
  if(table.byteLength%4)throw Error('Truncated schema');
  const schema=mem.array(new Int32Array(table.buffer,table.byteOffset,table.byteLength/4));
  const size=api.Inspect_configure(schema);
  const input=mem.allocate(size),output=mem.allocate(64*size);
  function json(words){
    if(words.length!==size)throw Error('Invalid frame size');
    mem.raw(input).set(words);
    const n=api.Inspect_json(input,input,output);
    return Buffer.from(mem.view(output).subarray(0,n)).toString('utf8');
  }
  return {json,size};
}
