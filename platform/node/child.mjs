import {execFile} from 'node:child_process';

// Guest code supplies an executable and argument vector. No shell expansion.
export function childPorts(mem,invoke,events){
  const live=new Map();
  function start(file,args,timeout,done){
    const child=execFile(mem.string(file),mem.strings(args),{encoding:'utf8',timeout,shell:false},
      (error,stdout,stderr)=>{
        const release=live.get(child);
        if(!release)return;
        live.delete(child);
        try{
          const code=error?.code;
          const status=!error?0:typeof code==='number'?1:typeof code==='string'?2:3;
          const data=[stdout,stderr,error?.message??'',status===2?code:'',
            error?.signal??'',String(error?.killed??'')];
          invoke('NodeChild_start:3',done,status,mem.array(data.map(mem.encode)),status===1?code:0);
        }finally{release();}
      });
    live.set(child,events.retain());
  }
  return {imports:{NodeChild_start:start},close(){
    for(const [child,release] of live){
      release();
      child.kill();
    }
    live.clear();
  }};
}
