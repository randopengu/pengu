// From the SDK root: node tests/media-save.mjs /path/to/built/media-hosts
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {deflateSync} from 'node:zlib';
import {runInNewContext} from 'node:vm';
import {loadPenguSession} from '../platform/media/session.mjs';
import {loadPenguModule} from '../platform/web/loader.mjs';
const host=resolve(process.argv[2]||'bin');
const dir=mkdtempSync(resolve('media-save-'));
const path=name=>join(dir,name);
const id='qa-'+process.pid+'-'+Date.now();
const file=path('.pengu-media/'+id+'.pgs');
const manifest=path('media.json');
const config={title:'Media save test',image:'test.pgi',module:'test.wasm',payload:'payload.bin',programs:[],uniforms:[]};
const options={encoding:'utf8',stdio:'pipe'};
const cli=(...args)=>execFileSync('bin/pengu',args,options);
const configure=(saveId,prior,next)=>{
  const data=Buffer.alloc(8);
  data.writeInt32LE(prior);data.writeInt32LE(next,4);
  writeFileSync(path(config.payload),Buffer.concat([Buffer.from([8,0,0,0]),deflateSync(data)]));
  writeFileSync(manifest,JSON.stringify({...config,saveId}));
};
const run=mode=>{
  execFileSync(join(host,'pengu-window'),['--manifest',manifest,'--'+mode],options);
};
function denied(service){
  for(const op of ['Load','Read','Begin','Write','Commit']){
    assert.equal(service['Media_save'+op](...(['Load','Commit'].includes(op)?[]:[1])),-1);
  }
}
try{
  process.env.HOME=dir;
  copyFileSync('tests/fixtures/media-save/session.pg.txt',path('test.pg'));
  copyFileSync('platform/media/media.pg',path('media.pg'));
  cli('build',path('test.pg'),'-o',path(config.image));
  cli('wasm',path('test.pg'),path(config.module));
  const wasm=readFileSync(path(config.module));
  configure(undefined,-1,0);run('vm');
  configure('../x',-1,0);run('jit');
  assert(!existsSync(path('.pengu-media')));
  configure(id,0,16384);run('vm');
  assert.equal(statSync(file).size,65548);
  assert.equal(statSync(file).mode&0o777,0o600);
  const full=readFileSync(file);
  configure(id,16384,3);run('jit');
  assert.equal(statSync(file).size,24);
  console.log('vm -> jit passed');
  const device=createRequire(import.meta.url)(join(host,'pengu-media.node'));
  function start(...args){device.configure(JSON.stringify([manifest,...args]));}
  configure(id,3,16384);start();
  const app=await loadPenguSession(loadPenguModule,wasm,device);
  assert.equal(app.enter(),1);
  assert.equal(statSync(file).size,24);
  assert.equal(app.pump(),1);
  assert.deepEqual(readFileSync(file),full);
  configure(id,16384,0);run('vm');
  configure(id+'-b',0,0);run('jit');
  writeFileSync(path('test.trace'),'1 2 3 first\n');
  start('--replay',path('test.trace'),'--captures',path('captures'));
  denied(device);
  configure(id,0,0);start();
  const corrupt=Buffer.from(full);corrupt[22]^=1;
  writeFileSync(file,corrupt);
  assert.equal(device.Media_saveLoad(),-1);
  unlinkSync(file);
  writeFileSync(path('outside'),full);
  symlinkSync(path('outside'),file);
  assert.equal(device.Media_saveLoad(),-1);
  unlinkSync(file);mkdirSync(file);
  assert.equal(device.Media_saveBegin(1),1);
  assert.equal(device.Media_saveWrite(-1),1);
  assert.equal(device.Media_saveCommit(),-1);
  assert.deepEqual(readdirSync(path('.pengu-media')),[id+'.pgs']);
  assert.deepEqual(readFileSync(path('outside')),full);
  console.log('node-wasm -> vm, replay denial, CRC, symlink and failed replace passed');
  cli('web','--media',manifest,'--out',path('page.html'));
  const html=readFileSync(path('page.html'),'utf8');
  assert(html.includes(id)&&html.includes('...mediaSave(config.saveId'));
  const source=readFileSync('platform/media/web/media.mjs','utf8');
  assert(html.includes(source.trim()));
  // Exercise the production storage function in two independent processes
  // using Node's Web Storage backend, in addition to the fault injection below.
  const webStore=path('local.db');
  const launch=source+'\nconst api=mediaSave("qa-web",false);';
  const storageCheck=code=>execFileSync(process.execPath,[
    '--experimental-webstorage','--localstorage-file='+webStore,'-e',launch+code
  ],options);
  storageCheck('if(api.Media_saveBegin(1)!==1||api.Media_saveWrite(-55)!==1||api.Media_saveCommit()!==1)throw Error("save");');
  storageCheck('if(api.Media_saveLoad()!==1||api.Media_saveRead(0)!==-55)throw Error("load");');
  const context={atob,btoa};
  const save=runInNewContext(source+'\nmediaSave',context);
  denied(save(id,false));
  const store=new Map();
  context.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  denied(save('../x',false));denied(save(undefined,false));denied(save(id,true));
  const web=save(id,false);
  const session=await loadPenguSession(loadPenguModule,wasm,{...web,Media_readWord:i=>i?16384:0,Media_closeWindow:()=>0});
  assert.equal(session.enter(),1);assert.equal(store.size,0);
  assert.equal(session.pump(),1);
  assert.deepEqual(Buffer.from(store.get('pengu-media:'+id),'base64'),full);
  const loaded=save(id,false);
  assert.equal(loaded.Media_saveLoad(),16384);
  assert.equal(loaded.Media_saveRead(0),-12345);
  assert.equal(save(id+'-b',false).Media_saveLoad(),0);
  context.localStorage.setItem=()=>{throw Error('quota');};
  assert.equal(loaded.Media_saveBegin(1),1);
  assert.equal(loaded.Media_saveWrite(99),1);
  assert.equal(loaded.Media_saveCommit(),-1);
  assert.equal(loaded.Media_saveLoad(),16384);
  Object.defineProperty(context,'localStorage',{get(){throw Error('blocked');}});
  denied(save(id,false));
  console.log('packed web player storage, envelope parity, quota and permission denial passed');
}finally{rmSync(dir,{recursive:true,force:true});}
