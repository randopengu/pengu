import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {endianness} from 'node:os';
import {loadPenguModule} from '../web/loader.mjs';
import {loadPenguSession} from '../media/session.mjs';
import {inspector} from './records.mjs';

function packet(words){
  const frame=Buffer.allocUnsafe(words.byteLength+4);
  frame.writeUInt32LE(words.length,0);
  frame.set(new Uint8Array(words.buffer,words.byteOffset,words.byteLength),4);
  return frame;
}

async function replay(bytes,base,format){
  const inspect=format==='--json'?inspector(base):undefined;
  const load=(mod,context,options)=>loadPenguModule(mod,context,{...options,log:console.error});
  const session=await loadPenguSession(load,bytes);
  session.reset();
  let frames=0;
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
    const args=line.trim().split(/\s+/).map(Number);
    if(args.length!==3||args.some(x=>x!==(x|0)))throw Error('Expected three int32 values');
    session.step(...args);
    const cells=session.words();
    const data=inspect?inspect.json(cells)+'\n':
      format==='--raw-json'?JSON.stringify(Array.from(cells))+'\n':packet(cells);
    if(!process.stdout.write(data))await once(process.stdout,'drain');
    frames++;
  }
  console.error(JSON.stringify({tier:'node-wasm',frames}));
}

export async function media({path:manifest,args,module,format}){
  if(endianness()!=='LE')throw Error('Little-endian host required');
  const base=dirname(manifest);
  const bytes=readFileSync(resolve(base,module));
  if(format)return replay(bytes,base,format);
  const device=createRequire(import.meta.url)(resolve(base,'pengu-media.node'));
  device.configure(JSON.stringify([manifest,...args]));
  const session=await loadPenguSession(loadPenguModule,bytes,device);
  session.enter();
  while(device.running())session.pump();
}
