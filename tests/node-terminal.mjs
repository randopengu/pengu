import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {changedRows,wrapRows,terminalPorts} from '../platform/node/terminal.mjs';

test('wrapping keeps graphemes intact and restores SGR on each row',()=>{
  assert.deepEqual(wrapRows('Ная🐧a\u0301BC',5),['Ная🐧','a\u0301BC']);
  assert.deepEqual(wrapRows('👩‍💻中文',4),['👩‍💻中','文']);
  assert.deepEqual(wrapRows('\x1b[31ma🐧b\x1b[0m',3),['\x1b[31ma🐧\x1b[0m','\x1b[31mb\x1b[0m']);
});
test('unchanged rows are not written and stale rows are cleared',()=>{
  assert.equal(changedRows(['a','b'],['a','b']),'');
  assert.equal(changedRows(['a','b','c'],['a','B']),'\x1b[2;1H\x1b[2KB\x1b[3;1H\x1b[2K');
});
test('fragmented input, resize, Ctrl+C and cleanup',async()=>{
  const input=new PassThrough(),output=new PassThrough();
  input.isTTY=true;
  input.isRaw=false;
  input.setRawMode=mode=>{input.isRaw=mode;};
  const api=terminalPorts({encode:x=>x,string:x=>x},input,output);
  api.Terminal_begin();
  try{
    assert.equal(input.isRaw,true);
    input.write('\x1b[');input.write('A');
    assert.equal(await api.TerminalInput_readKey(),'@up');
    output.emit('resize');
    assert.equal(await api.TerminalInput_readKey(),'@resize');
    input.end('я\x03');
    assert.equal(await api.TerminalInput_readKey(),':я');
    assert.equal(await api.TerminalInput_readKey(),'');
  }finally{api.Terminal_finish();}
  assert.equal(input.isRaw,false);
  assert.equal(input.listenerCount('data'),0);
  assert.equal(output.listenerCount('resize'),0);
});
