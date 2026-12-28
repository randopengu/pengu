import {gzipSync,gunzipSync,deflateSync,inflateSync,deflateRawSync,inflateRawSync} from 'node:zlib';

const operations=[null,gzipSync,gunzipSync,deflateSync,inflateSync,deflateRawSync,inflateRawSync];
const max=16*1024*1024;
export function compression(mem){
  let error='',result=null;
  function call(frame){
    if(frame.length<3||frame.length>max+3)throw Error('Invalid compression frame');
    const [op,limit,level]=frame,payload=frame.subarray(3);
    if(op===0){
      for(let i=0;i<Math.min(error.length,payload.length);i++)payload[i]=error.charCodeAt(i);
      return error.length;
    }
    if(op===7){
      if(!result||payload.length!==result.length)throw Error('Invalid compressed transfer');
      payload.set(result);
      result=null;
      return payload.length;
    }
    result=null;
    if(!operations[op]||limit<1||limit>max||level< -1||level>9)throw Error('Invalid compression parameters');
    const input=Buffer.from(payload);
    const {buffer,engine}=operations[op](input,{level,maxOutputLength:limit,info:true});
    if(engine.bytesWritten!==input.length)throw Error('Trailing compressed data');
    result=buffer;
    return result.length;
  }
  return ptr=>{
    try{return call(mem.view(ptr));}
    catch(e){
      error=e.code==='ERR_BUFFER_TOO_LARGE'?'Compression output limit exceeded':e.message.slice(0,2048).toWellFormed();
      return -1;
    }
  };
}
