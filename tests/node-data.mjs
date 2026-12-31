import {strict as assert} from 'node:assert';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const bin=fileURLToPath(new URL('../bin/pengu',import.meta.url));
test('wide records retain field names and values in the VM and Node',t=>{
  const dir=mkdtempSync(join(tmpdir(),'pengu-wide-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const fields=Array.from({length:128},(_,i)=>'f'+i);
  const values=fields.map((k,i)=>k+':'+i).reverse().join(',');
  const run=(...args)=>execFileSync(bin,args,{cwd:dir,encoding:'utf8',timeout:30000});
  writeFileSync(join(dir,'wide.pg'),`
struct Wide {${fields.map(k=>k+':int').join(',')}}
component WideApp {
    state { saved:Wide={${values}}; }
    function main():void {
        const local:Wide={${values}};
        log(this.saved.f127+local.f64);
    }
}
export {WideApp}`);
  run('build','wide.pg','-o','wide.pgi');
  assert.equal(run('run','wide.pgi','main','--vm'),'191\n');
  assert.equal(run('node','wide.pg'),'191\n');
});

test('wide unions preserve high tags through array assignment, VM, JIT and Node',t=>{
  const dir=mkdtempSync(join(tmpdir(),'pengu-union-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const run=(...args)=>execFileSync(bin,args,{cwd:dir,encoding:'utf8',timeout:30000});
  for(const count of [9,260]){
    const types=Array.from({length:count},(_,i)=>'R'+i);
    const last=count-1;
    writeFileSync(join(dir,'union.pg'),`
${types.map((name,i)=>'struct '+name+' { f'+i+':int }').join('\n')}
component Probe {
    function main():void {
        const a:R0={f0:7};
        const b:R${last}={f${last}:91};
        const items:(${types.join(' | ')})[]=[a,b];
        items[0]=b;
        const x=items[0];
        if(x is R${last}){log((x as R${last}).f${last});}
    }
}
export {Probe}`);
    run('build','union.pg','-o','union'+count+'.pgi');
    for(const mode of ['--vm','--jit'])assert.equal(run('run','union'+count+'.pgi','main',mode),'91\n');
    assert.equal(run('node','union.pg'),'91\n');
  }
});

test('JSON image loader accepts more than eight variants and rejects duplicates',()=>{
  const members=['int','bool','string','decimal','long','null','int[]','string[]','decimal[]'];
  const program={version:1,sums:[{members}],state:[],functions:[
    {name:'main',params:[],result:'void',locals:[],code:[{op:'ret'}]}
  ]};
  const start=()=>execFileSync(bin+'-runtime',[],{
    encoding:'utf8',input:JSON.stringify({program,threshold:10})+'\n',stdio:'pipe',timeout:30000
  });
  assert.equal(JSON.parse(start()).ready,true);
  members.push('int');
  assert.throws(start,/duplicate union member/);
});

test('recursive messages need a finite branch, independent of declaration order',t=>{
  const dir=mkdtempSync(join(tmpdir(),'pengu-recursive-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const run=(...args)=>execFileSync(bin,args,{cwd:dir,encoding:'utf8',stdio:'pipe',timeout:30000});
  const source=`
struct Progress { data:Agent | Done }
struct Agent { message:Progress | Text }
struct Done { code:int }
struct Text { content:string }
component Nested {
    function main():void {
        const leaf:Text={content:"ok"};
        const agent:Agent={message:leaf};
        const progress:Progress={data:agent};
        const next:Agent={message:progress};
        const items:(Progress | Text)[]=[next.message];
        const x=items[0];
        if(x is Progress){
            const data=(x as Progress).data;
            if(data is Agent){
                const msg=(data as Agent).message;
                if(msg is Text){log((msg as Text).content);}
            }
        }
    }
}
export {Nested}
`;
  const file=join(dir,'nested.pg');
  writeFileSync(file,source);
  run('build','nested.pg','-o','nested.pgi');
  for(const mode of ['--vm','--jit'])assert.equal(run('run','nested.pgi','main',mode),'ok\n');
  assert.equal(run('node','nested.pg'),'ok\n');
  writeFileSync(file,source.replace('Progress | Text','Text | Progress'));
  assert.equal(run('node','nested.pg'),'ok\n');
  writeFileSync(file,`
struct A { step:B | C }
struct B { next:A, name:string }
struct C { next:A }
component Cycle {function main():void {log(1);}}
export {Cycle}`);
  assert.throws(()=>run('node','nested.pg'),/PGB345/);
  assert.throws(()=>run('build','nested.pg','-o','invalid.pgi'),/PGB345/);
});
