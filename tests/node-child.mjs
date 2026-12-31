import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {nodeProgram} from '../platform/node/host.mjs';

const bin=fileURLToPath(new URL('../bin/pengu',import.meta.url));
function fixture(t,script){
  const dir=mkdtempSync(join(tmpdir(),'pengu-child-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'app.pg');
  writeFileSync(path,`
import {NodeChild,ExecError} from "packages/node/child.pg";
import {Process} from "packages/node";
component App {
    function main():void {
        NodeChild.execFile(Process.node(),["-e",${JSON.stringify(script)}],0.0,(error,out,err)=>{
            log(out.trim());log(err.trim());
            if(error!=null){log((error as ExecError).code==7.0);}
        });
    }
}
export {App}`);
  return path;
}

test('child callbacks drain in CLI with stdout, stderr and numeric status',t=>{
  const path=fixture(t,"console.log('hello');console.error('warn');process.exitCode=7");
  const r=spawnSync(bin,['node',path],{encoding:'utf8',timeout:20000});
  assert.equal(r.status,0,r.stderr);
  assert.equal(r.stdout,'hello\nwarn\ntrue\n');
});

test('closing a program cancels pending child callbacks',async t=>{
  const path=fixture(t,"setTimeout(()=>console.log('too late'),1000)");
  const logs=[];
  const app=await nodeProgram(path,{base:tmpdir(),log:x=>logs.push(x)});
  app.invoke('App_main');
  app.close();
  await app.drain();
  assert.deepEqual(logs,[]);
});
