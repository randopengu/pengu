import {watch} from 'node:fs';
import {handles,waitFor} from './events.mjs';

const watchers=handles();
export default async function events(method,{id,path,ms}){
  if(method==='open'){
    const queue=[];
    const item={queue};
    item.source=watch(path,(kind,name)=>{
      if(item.overflow)return;
      if(queue.length===256){
        queue.length=0;
        item.overflow=true;
        queue.push({kind:'overflow',name:''});
      }else queue.push({kind,name:name??''});
    });
    item.source.on('error',e=>{item.error=e;});
    return watchers.add(item);
  }
  if(method==='close'){watchers.take(id).source.close();return;}
  if(method!=='next')throw Error('Unknown file watch operation');
  const item=watchers.get(id);
  if(item.error)throw item.error;
  if(!item.queue.length){
    try{await waitFor(item.source,'change',ms);}
    catch(e){
      if(e.code==='ETIMEDOUT')return {kind:'timeout',name:''};
      throw e;
    }
  }
  item.overflow=false;
  return item.queue.shift();
}
export function close(){
  for(const item of watchers.all())item.source.close();
  watchers.clear();
}
