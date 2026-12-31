import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const bin=fileURLToPath(new URL('../bin/pengu',import.meta.url));
function fixture(t,src){
  const cwd=mkdtempSync(join(tmpdir(),'pengu-check-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  writeFileSync(join(cwd,'demo.pg'),src);
  return (command,...args)=>{
    const result=spawnSync(bin,[command,'demo.pg',...args],{cwd,encoding:'utf8',timeout:60000});
    if(result.error)throw result.error;
    return result;
  };
}
test('Node any preserves aliases, heterogeneous arrays, null, tests and primitive casts',t=>{
  const run=fixture(t,`import {any,AnyOps} from "packages/node/any.pg";
component Demo {
    function main():void {
        let x:any=42;log(x+1);x="hi";log(x);x=true;log(x);
        x={name:"Ная",parts:[1,"ok",null]};
        const y:any=x;
        x.name="test";log(y["name"]);log(x.name.toUpperCase());
        log(x.parts[1] is string);log(x.parts[0] as int);
        log(x.parts[2]);log(x.missing);log(x==y);
    }
}
export {Demo}`);
  const result=run('node');
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.trim(),'43\nhi\ntrue\ntest\nTEST\ntrue\n1\nnull\nundefined\ntrue');
});
for(const [code,body] of [
  ['PGB117','log(0);\n'.repeat(1201)],
  ['PGB153','if(true){log(1);}\n'.repeat(33)],
  ['PGB176','if(true){'.repeat(4)+'log(0);'+'}'.repeat(4)]
]){
  test(code+' is opt-in on native and Node',t=>{
    const run=fixture(t,'component Demo {function main():void {\n'+body+'}} export {Demo}');
    for(const args of [[],['--target','node']]){
      const normal=run('check',...args);
      assert.equal(normal.status,0,normal.stderr);
      for(const [cmd,...flags] of [['lint'],['check','--lint']]){
        const result=run(cmd,...args,...flags);
        assert.notEqual(result.status,0);
        assert.match(result.stderr,new RegExp(code));
      }
    }
  });
}
