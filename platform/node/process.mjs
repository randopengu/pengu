// Trusted local programs only. Commands always use an argument vector.
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {openSync,closeSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
export function processPorts(mem,base,args) {
  const {string,strings,encode,view,array,raw}=mem;
  const streams=new Map(),hashes=new Map();
  let next=0;
  function get(map,id){
    const value=map.get(id);
    if(!value)throw Error('Invalid or closed handle');
    return value;
  }
  const stream=id=>get(streams,id);
  function part(id,at,n){
    const bytes=stream(id).stdout;
    if(at<0||n<0||at+n>bytes.length)throw RangeError('Read past end of stream');
    return bytes.subarray(at,at+n);
  }
  function run(p,argv,stdin,limit,cwd=base,env=process.env){
    if(limit<=0)throw RangeError('Timeout must be positive');
    const io=Number.isInteger(stdin)?{stdio:[stdin,'pipe','pipe']}:{input:stdin};
    const result=spawnSync(string(p),strings(argv),{
      shell:false,cwd,env,...io,timeout:limit,maxBuffer:128<<20,windowsHide:true
    });
    if(result.error?.code==='ETIMEDOUT'){
      streams.set(++next,{status:124,stdout:Buffer.alloc(0),stderr:Buffer.from('Child process timed out')});
      return next;
    }
    if(result.error)throw result.error;
    if(result.signal)throw Error('Child stopped by '+result.signal);
    streams.set(++next,result);
    return next;
  }
  function copy(bytes,words){
    new Uint8Array(words.buffer,words.byteOffset,words.byteLength).set(bytes);
  }
  return {
    Process_launch:(p,a,d,e,i,o,r,ms)=>{
      const env={...process.env},fds=[];
      for(const item of strings(e)){
        const at=item.indexOf('=');
        if(at<1)throw TypeError('Expected NAME=value');
        env[item.slice(0,at)]=item.slice(at+1);
      }
      const file=(s,mode)=>{
        if(!s)return 'inherit';
        const fd=openSync(resolve(base,s),mode);fds.push(fd);return fd;
      };
      try{
        const out=file(string(o),'w');
        const stdio=[file(string(i),'r'),out,string(o)===string(r)?out:file(string(r),'w')];
        const child=spawnSync(string(p),strings(a),{cwd:resolve(base,string(d)),env,stdio,timeout:ms,windowsHide:true});
        if(child.error?.code==='ETIMEDOUT')return 124;
        if(child.error)throw child.error;
        return child.status??1;
      }finally{for(const fd of fds)closeSync(fd);}
    },
    Process_node:()=>encode(process.execPath),
    Process_args:()=>array(args.map(encode)),
    Process_capture:(p,a,input,ms)=>run(p,a,string(input),ms),
    Process_captureFile:(p,a,path,ms)=>{
      const fd=openSync(resolve(base,string(path)),'r');
      try{return run(p,a,fd,ms);}
      finally{closeSync(fd);}
    },
    Process_captureAt:(p,a,dir,clean,input,ms)=>
      run(p,a,string(input),ms,resolve(base,string(dir)),clean?{PATH:''}:process.env),
    Process_captureLines:(p,a,data,ms)=>run(p,a,strings(data).join('\n')+'\n',ms),
    Process_captureBytes:(p,a,input,ms)=>run(p,a,Buffer.from(view(input)),ms),
    Process_status:id=>stream(id).status,
    Process_saveByteArray:(id,p)=>{
      const bytes=JSON.parse(stream(id).stdout.toString('utf8'));
      if(!Array.isArray(bytes)||!bytes.every(n=>Number.isInteger(n)&&n>=0&&n<=255))return 0;
      writeFileSync(resolve(base,string(p)),Buffer.from(bytes));
      return 1;
    },
    Process_stdout:id=>encode(stream(id).stdout.toString('utf8')),
    Process_stderr:id=>encode(stream(id).stderr.toString('utf8')),
    Process_close:id=>{stream(id);streams.delete(id);},
    Bytes_size:id=>stream(id).stdout.byteLength,
    Bytes_word:(id,at)=>part(id,at,4).readInt32LE(),
    Bytes_read:(id,at,n)=>array(part(id,at,n)),
    Bytes_same:(a,b)=>+stream(a).stdout.equals(stream(b).stdout),
    Bytes_readWords:(id,at,p)=>{
      const dst=view(p);
      copy(part(id,at,dst.byteLength),dst);
    },
    // The Pengu caller declares the concrete .pgl layout of its destination.
    Records_read:(id,at,p)=>{
      const dst=raw(p);
      copy(part(id,at,dst.byteLength),dst);
    },
    Records_load:(p,target)=>{
      const src=view(p),dst=raw(target);
      if(src.length!==dst.length)throw RangeError('Layout size mismatch');
      dst.set(src);
    },
    Digest_begin:()=>{hashes.set(++next,createHash('sha256'));return next;},
    Digest_update:(id,file,at,n)=>{get(hashes,id).update(part(file,at,n));},
    Digest_bytes:(id,p)=>{get(hashes,id).update(Buffer.from(view(p)));},
    Digest_end:id=>{
      const hex=get(hashes,id).digest('hex');
      hashes.delete(id);return encode(hex);
    }
  };
}
