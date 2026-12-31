import fs from 'node:fs';
import {isatty} from 'node:tty';
import {basename,dirname,extname,join,relative,resolve,sep} from 'node:path';
import {arch,platform,tmpdir,availableParallelism} from 'node:os';
import {createHash} from 'node:crypto';
import {sdk} from './project.mjs';

export class ProgramExit extends Error {
  constructor(status){super('Process exited with '+status);this.name='ProgramExit';this.status=status;}
}

function limited(path,n){
  let fd;
  try{
    fd=fs.openSync(path,'r');
    const {size}=fs.fstatSync(fd);
    if(size>n||size===0)return '';
    const buf=Buffer.alloc(size);
    let pos=0;
    while(pos<size){
      const got=fs.readSync(fd,buf,pos,size-pos,null);
      if(!got)return '';
      pos+=got;
    }
    return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buf);
  }catch(error){return error.code==='ENOENT'?null:'';}
  finally{if(fd!==undefined)fs.closeSync(fd);}
}

function atomic(path,text){
  let dir;
  try{
    fs.mkdirSync(dirname(path),{recursive:true,mode:0o700});
    dir=fs.mkdtempSync(join(dirname(path),'.write-'));
    const temp=join(dir,'data');
    fs.writeFileSync(temp,text,{flag:'wx'});
    fs.renameSync(temp,path);
    return true;
  }catch{return false;}
  finally{if(dir)fs.rmSync(dir,{recursive:true,force:true});}
}

function input(n){
  if(n<1||n>65536)throw new RangeError('Invalid input buffer size');
  const bytes=Buffer.alloc(n);
  return bytes.subarray(0,fs.readSync(0,bytes,0,n,null));
}

export function systemPorts(mem,base){
  const {string:s,strings,encode:e,view,array}=mem;
  const path=p=>resolve(base,s(p));
  const stat=p=>fs.statSync(path(p),{throwIfNoEntry:false});
  const dirs=[];
  return {close(){for(const dir of dirs.reverse())fs.rmSync(dir,{force:true,recursive:true});},imports:{
    Path_absolute:p=>e(path(p)), Path_real:p=>e(fs.realpathSync(path(p))),
    Path_parent:p=>e(dirname(s(p))), Path_name:p=>e(basename(s(p))),
    Path_extension:p=>e(extname(s(p))),
    Path_relative:(a,b)=>e(relative(path(a),path(b)).split(sep).join('/')),
    Fs_executable:p=>{try{fs.accessSync(path(p),fs.constants.X_OK);return +!!stat(p)?.isFile();}catch{return 0;}},
    Fs_isLink:p=>+!!fs.lstatSync(path(p),{throwIfNoEntry:false})?.isSymbolicLink(),
    Fs_symlink:(a,b)=>fs.symlinkSync(path(a),path(b)),
    Fs_mtime:p=>fs.statSync(path(p),{bigint:true}).mtimeNs,
    Fs_file:p=>+(stat(p)?.isFile()??false),Fs_directory:p=>+(stat(p)?.isDirectory()??false),
    Fs_size:p=>BigInt(fs.statSync(path(p)).size),Fs_list:p=>array(fs.readdirSync(path(p)).sort().map(e)),
    Fs_base64:p=>e(fs.readFileSync(path(p),'base64')),
    Fs_utf8:p=>e(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(path(p)))),
    Fs_copyTree:(a,b)=>fs.cpSync(path(a),path(b),{recursive:true,force:false,errorOnExist:true,preserveTimestamps:true}),
    Fs_copy:(a,b)=>fs.copyFileSync(path(a),path(b)),
    Fs_createLines:(p,lines)=>fs.writeFileSync(path(p),strings(lines).join('\n')+'\n',{flag:'wx'}),
    Fs_create:(p,t)=>fs.writeFileSync(path(p),s(t),{flag:'wx'}),
    Fs_writeUnits:(p,a)=>fs.writeFileSync(path(p),mem.text(view(a))),
    Fs_write:(p,t)=>fs.writeFileSync(path(p),s(t)),
    Fs_truncate:(p,n)=>fs.truncateSync(path(p),n),
    Fs_binary:(p,v)=>fs.writeFileSync(path(p),Buffer.from(view(v))),
    Fs_mkdir:(p,exclusive)=>{
      const dest=path(p);
      if(exclusive)fs.mkdirSync(dirname(dest),{recursive:true});
      fs.mkdirSync(dest,{recursive:!exclusive});
    },
    Fs_temp:p=>{
      const dir=fs.mkdtempSync(join(s(p)?path(p):tmpdir(),'pengu-'));
      dirs.push(dir);return e(dir);
    },
    Fs_rename:(a,b)=>fs.renameSync(path(a),path(b)),
    Fs_link:(a,b)=>{try{fs.linkSync(path(a),path(b));return 1;}catch{return 0;}},
    Fs_undoLink:(a,b)=>{
      const from=stat(a),to=fs.lstatSync(path(b),{throwIfNoEntry:false});
      if(to&&from&&to.dev===from.dev&&to.ino===from.ino)fs.unlinkSync(path(b));
    },
    Fs_same:(a,b)=>+fs.readFileSync(path(a)).equals(fs.readFileSync(path(b))),
    Fs_remove:p=>fs.unlinkSync(path(p)),
    Fs_hash:p=>e(createHash('sha256').update(fs.readFileSync(path(p))).digest('hex')),
    Fs_atomic:(p,t)=>+atomic(path(p),strings(t).join('')),
    Fs_limitedLines:(p,n)=>{
      const text=limited(path(p),n);
      return array(text===null?[]:text.split('\n').map(e));
    },
    System_sdk:()=>e(resolve(sdk)), System_env:k=>e(process.env[s(k)]??''),
    System_version:()=>e(process.version), System_os:()=>e(platform()),System_arch:()=>e(arch()),
    System_now:()=>process.hrtime.bigint(),
    System_cores:availableParallelism,System_isTTY:()=>+isatty(0),
    System_readInput:n=>array(input(n)),
    StdioPort_read:p=>{const dst=view(p),bytes=input(dst.length);dst.set(bytes);return bytes.length;},
    StdioPort_write:(err,p)=>(err?process.stderr:process.stdout).write(s(p)),
    System_output:p=>process.stdout.write(Buffer.from(view(p))),
    System_error:p=>process.stderr.write(s(p)),System_print:p=>process.stdout.write(s(p)),
    System_exit:status=>{throw new ProgramExit(status);}
  }};
}
