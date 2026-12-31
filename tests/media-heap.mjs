import {strict as assert} from 'node:assert';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {loadPenguSession} from '../platform/media/session.mjs';
import {loadPenguModule} from '../platform/web/loader.mjs';

const temp=mkdtempSync(resolve('media-heap-'));
try{
  function compile(source){
    const output=join(temp,'test.wasm');
    execFileSync('bin/pengu',['wasm',source,output],{stdio:'inherit'});
    return new WebAssembly.Module(readFileSync(output));
  }
  const plain=compile('tests/programs/hello.pg');
  assert(!WebAssembly.Module.exports(plain).some(t=>t.name==='__pengu_collect'));
  const mod=compile('tests/media-heap.pg');
  let api;
  const session=await loadPenguSession(async(...args)=>{
    const loaded=await loadPenguModule(...args);
    api=loaded.exports;
    return loaded;
  },mod,{Media_resourceSize:()=>42});
  assert.equal(typeof api.__pengu_collect,'function');
  session.prepare();
  for(let i=1;i<=14;i++){
    // Allocate temporary data beyond the collection threshold.
    const scratch=api.__pengu_array(2250000,4);
    assert.ok(scratch);
    const a=new Int32Array(api.memory.buffer,scratch+4,2250000);
    assert.equal(a[0],0);
    assert.equal(a.at(-1),0);
    a.fill(1234);
    assert.equal(session.step(i,0,0),2*i);
    assert.equal(session.advance(),3+i);
    assert.equal(session.pump(),i);
    assert.deepEqual([...session.words()],[i+3,i,i*2]);
  }
  assert.ok(api.memory.buffer.byteLength<32*1024*1024);
  console.log('Media heap checks passed',api.memory.buffer.byteLength/65536,'pages');
}finally{rmSync(temp,{recursive:true,force:true});}
