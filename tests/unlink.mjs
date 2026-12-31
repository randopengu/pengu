// Run from the SDK root with Node 22.16+ and the native runner installed.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,rmdirSync,unlinkSync,symlinkSync,writeFileSync} from 'node:fs';
import {join,relative} from 'node:path';
import {nodeProgram} from '../platform/node/host.mjs';

const source='tests/programs/services/unlink.pg';
if(process.argv[2]==='denied'){
  assert.equal(process.permission.has('fs.write'),false);
  const app=await nodeProgram(source);
  try{assert.equal(app.invoke('UnlinkTest_denied',app.mem.encode(process.argv[3])),42);}
  finally{app.close();}
}else{
  const temp=relative(process.cwd(),mkdtempSync(join(process.cwd(),'unlink-')));
  const image=join(temp,'test.pgi');
  const cli=(...args)=>execFileSync('bin/pengu',args,{encoding:'utf8'}).trim();
  try{
    cli('build',source,'-o',image);
    for(const mode of ['vm','jit','node']){
      const root=join(temp,mode);
      mkdirSync(root);
      mkdirSync(root+'/empty');
      mkdirSync(root+'/other/sub',{recursive:true});
      for(const name of ['keep','сейв🌙','name','other/name'])writeFileSync(root+'/'+name,name);
      symlinkSync('keep',root+'/link');
      symlinkSync('other/sub',root+'/alias');
      const run=(method,...flags)=>cli('run',image,method,'--'+mode,'--args',JSON.stringify([root]),...flags);
      if(mode==='node'){
        execFileSync(process.execPath,['--permission','--allow-fs-read=*','tests/unlink.mjs','denied',root]);
      }else assert.equal(run('denied'),'42');
      assert.equal(readFileSync(root+'/keep','utf8'),'keep');
      if(mode==='node'){
        const app=await nodeProgram(source);
        try{assert.equal(app.invoke('UnlinkTest_main',app.mem.encode(root)),42);}
        finally{app.close();}
      }else assert.equal(run('main','--files'),'42');
      assert.equal(readFileSync(root+'/keep','utf8'),'keep');
      assert.equal(readFileSync(root+'/name','utf8'),'name');
      assert.equal(lstatSync(root+'/empty').isDirectory(),true);
      for(const name of ['missing','сейв🌙','link','other/name'])assert.equal(existsSync(root+'/'+name),false);
      assert.deepEqual([...readFileSync(root+'/stream')],[0,1,42,3,4]);
      console.log(mode+' passed');
    }
  }finally{
    // Remove only known fixtures, never descend into a symlink.
    for(const mode of ['vm','jit','node']){
      const root=join(temp,mode);
      if(!existsSync(root))continue;
      for(const file of ['alias','link','keep','сейв🌙','stream','name','other/name']){
        try{unlinkSync(join(root,file));}catch(e){if(e.code!=='ENOENT')throw e;}
      }
      for(const dir of ['empty','other/sub','other','']){
        if(existsSync(join(root,dir)))rmdirSync(join(root,dir));
      }
    }
    if(existsSync(image))unlinkSync(image);
    rmdirSync(temp);
  }
}
