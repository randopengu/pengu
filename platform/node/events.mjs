// Worker-local helpers for asynchronous Node APIs. Every wait detaches
// its event listeners on success, error and deadline.
export function deadline(ms,start) {
  return new Promise((resolve,reject)=>{
    let cancel,done=false;
    const finish=(error,result)=>{
      if(done)return;
      done=true;
      clearTimeout(timer);
      cancel?.();
      if(error)reject(error);else resolve(result);
    };
    const timer=setTimeout(()=>finish(Object.assign(Error('deadline expired'),{code:'ETIMEDOUT'})),ms);
    try{
      cancel=start(finish);
      if(done)cancel?.();
    }catch(e){finish(e);}
  });
}

export function waitFor(source,event,ms) {
  return deadline(ms,finish=>{
    const success=()=>finish(),failure=e=>finish(e);
    source.once(event,success);
    source.once('error',failure);
    return ()=>{source.off(event,success);source.off('error',failure);};
  });
}

export function handles() {
  const table=new Map();
  let next=0;
  return {
    add(value){table.set(++next,value);return next;},
    get(id){
      if(!table.has(id))throw Error('Closed or unknown handle');
      return table.get(id);
    },
    take(id){const result=this.get(id);table.delete(id);return result;},
    all(){return table.values();},
    clear(){table.clear();}
  };
}
