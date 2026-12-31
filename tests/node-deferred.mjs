import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const bin=fileURLToPath(new URL('../bin/pengu',import.meta.url));
test('deferred executors run eagerly and retain their callbacks',t=>{
  const dir=mkdtempSync(join(tmpdir(),'pengu-deferred-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'app.pg');
  writeFileSync(path,`
import {NodeDeferred} from "packages/node/deferred.pg";
component App {
    async function main():void {
        const timer=NodeDeferred.timer(()=>{log("unexpected");},30000.0);
        NodeDeferred.cancel(timer);
        NodeDeferred.cancel(timer);
        const p=NodeDeferred.create((ok,no)=>{
            log("start");
            NodeDeferred.immediate(()=>{ok();no("ignored");});
        });
        log("scheduled");
        await p;
        await p;
        log("ready");
        try {await NodeDeferred.create((ok,no)=>{throw "failed";});}
        catch(reason){log(reason);}
        await NodeDeferred.create((ok,no)=>{
            NodeDeferred.timeout(()=>{log("late");},20.0);
            NodeDeferred.microtask(ok);
        });
    }
}
export {App}`);
  const r=spawnSync(bin,['node',path],{cwd:dir,encoding:'utf8',timeout:20000});
  assert.equal(r.status,0,r.stderr);
  assert.equal(r.stdout,'start\nscheduled\nready\nfailed\nlate\n');
});
