// From the SDK root with a current native runner: node tests/directory.mjs
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmdirSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {nodeProgram} from '../platform/node/host.mjs';

const source='tests/programs/services/directory.pg';
const cli=(...args)=>execFileSync('bin/pengu',args,{encoding:'utf8'}).trim();
const invoke=(app,method,root)=>app.invoke('DirectoryTest_'+method,app.mem.encode(root));
if(process.argv[2]==='denied'){
  const root=process.argv[3];
  assert.equal(process.permission.has('fs.read',resolve(root)),false);
  const app=await nodeProgram(source);
  try{assert.equal(invoke(app,'denied',root),42);}
  finally{app.close();}
}else{
  const temp=relative(process.cwd(),mkdtempSync(join(process.cwd(),'directory-')));
  const image=join(temp,'test.pgi'),root=join(temp,'тест🌙');
  const cleanup=[()=>rmdirSync(temp)];
  function create(name,fn){
    const path=join(root,name);
    fn(path);
    cleanup.push(()=>unlinkSync(path));
  }
  try{
    cli('build',source,'-o',image);
    cleanup.push(()=>unlinkSync(image));
    for(const part of ['','empty','large']){
      const path=join(root,part);
      mkdirSync(path);
      cleanup.push(()=>rmdirSync(path));
    }
    for(const name of ['.dot','сейв🌙'])create(name,p=>writeFileSync(p,'x'));
    create('link',p=>symlinkSync('.dot',p));
    create('alias',p=>symlinkSync('empty',p));
    create('broken',p=>symlinkSync('missing',p));
    const count=1024;
    for(let i=0;i<count;i++)create('large/'+i,p=>writeFileSync(p,''));
    for(const mode of ['vm','jit']){
      const run=(method,...flags)=>Number(cli('run',image,method,'--'+mode,'--args',JSON.stringify([root]),...flags));
      assert.equal(run('denied'),42);
      assert.equal(run('main','--files'),42);
      assert.equal(run('repeat','--files'),42);
      assert.equal(run('count','--files'),count);
      assert.equal(run('limit','--files'),42);
      console.log(mode+' passed');
    }
    const allowed=['platform','tests','language','bin','compiler'].map(dir=>'--allow-fs-read='+resolve(dir));
    execFileSync(process.execPath,['--permission',...allowed,'tests/directory.mjs','denied',root]);
    const app=await nodeProgram(source);
    try{
      assert.equal(invoke(app,'main',root),42);
      assert.equal(invoke(app,'repeat',root),42);
      assert.equal(invoke(app,'count',root),count);
      assert.equal(invoke(app,'limit',root),42);
    }finally{app.close();}
    console.log('node passed');
  }finally{for(const remove of cleanup.reverse())remove();}
}
