// Run against a linked build with its original client.pgi and media.json.
import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync,copyFileSync,cpSync,constants} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
const base=resolve(process.argv[2]);
const root=mkdtempSync(join(tmpdir(),'pengu-media-link-'));
try{
  const manifest=JSON.parse(readFileSync(join(base,'media.json')));
  for(const name of ['media.json',manifest.payload]){
    assert.match(name,/^[a-zA-Z0-9_.-]+$/);
    copyFileSync(join(base,name),join(root,name),constants.COPYFILE_FICLONE);
  }
  if(manifest.programs.length)cpSync(join(base,'shaders'),join(root,'shaders'),{recursive:true});
  assert.equal(manifest.image,'client.pgi');
  const image=readFileSync(join(base,manifest.image));
  const entry=join(root,'start.txt');
  writeFileSync(entry,'0 0 0 first\n');
  function run(bytes,subdir){
    writeFileSync(join(root,manifest.image),bytes);
    const args=['--manifest',join(root,'media.json'),'--aot','--replay',entry,'--captures',join(root,subdir)];
    const p=spawnSync(join(base,'pengu-window-aot'),args,{encoding:'utf8',timeout:40000,
      env:{...process.env,HOME:root,SDL_AUDIODRIVER:'dummy'}});
    if(p.error)throw p.error;
    return p;
  }
  const ok=run(image,'initial');
  assert.equal(ok.status,0,ok.stderr);
  assert.match(ok.stdout,/first at 1/);
  const details=JSON.parse(ok.stderr.split('\n').find(s=>s.startsWith('{"engine":')));
  assert.equal(details.engine,'aot');
  assert.equal(details.runtime.compile_ms,0);
  assert.equal(details.aot_calls,3);
  image[image.length-1]^=1;
  const mismatch=run(image,'changed');
  assert.equal(mismatch.status,1,mismatch.stderr);
  assert.match(mismatch.stderr,/client PGI differs from linked media code/);
  console.log('Linked media validated the matching image and refused a changed image.');
}finally{rmSync(root,{recursive:true,force:true});}
