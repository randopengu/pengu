import {spawn} from 'node:child_process';
import {openSync,closeSync} from 'node:fs';

const jobs=new Map();
let next=0;
export default async function job(method,args){
  if(method==='start'){
    const [name,file,...argv]=args,fd=openSync(file,'w');
    let child;
    try{child=spawn(name,argv,{stdio:['ignore',fd,fd],shell:false});}
    finally{closeSync(fd);}
    const ended=new Promise(done=>{
      child.once('error',()=>done(127));
      child.once('exit',code=>done(code??1));
    });
    jobs.set(++next,{child,ended});return next;
  }
  const {child,ended}=jobs.get(args);
  if(method==='stop')child.kill();
  else if(method!=='wait')throw Error('Unknown job operation');
  const status=await ended;jobs.delete(args);return status;
}
export async function close(){
  for(const {child} of jobs.values())child.kill();
  await Promise.all([...jobs.values()].map(j=>j.ended));
}
