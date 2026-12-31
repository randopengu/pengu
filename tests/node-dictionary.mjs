import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const bin=fileURLToPath(new URL('../bin/pengu',import.meta.url));
test('Dictionary keeps tagged records and callbacks live on VM, JIT and Node',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'dictionary-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  writeFileSync(join(cwd,'dict.pg'),`
import {Dictionary} from "packages/stdlib";
struct Task {name:string, run:()=>void}
struct Job {name:string}
component Demo {
    function main():void {
        const tasks=Dictionary<Task | Job>();
        const task:Task={name:"task",run:()=>{log("called");}};
        const job:Job={name:"job"};
        tasks.set("",task);
        for(i in 0..40){tasks.set("key"+i,job);}
        tasks.set("key1",task);
        const alias=tasks;
        log(alias.remove("key0"));
        log(alias.remove("key0"));
        log(tasks.size());
        log(tasks.keys()[1]);
        log(tasks.values().length);
        log(tasks.has("key0"));
        const first=tasks.get("key1");
        if(first is Task){const t=first as Task;t.run();}
        const last=tasks.requireKey("key39");
        if(last is Job){log((last as Job).name);}
        log(tasks.has(""));
    }
}
export {Demo}`);
  for(const args of [['node','dict.pg'],['run','dict.pg','main','--vm'],['run','dict.pg','main','--jit']]){
    const output=execFileSync(bin,args,{cwd,encoding:'utf8',timeout:30000});
    assert.equal(output.trim(),'true\nfalse\n40\nkey1\n40\nfalse\ncalled\njob\ntrue');
  }
});
