import {openSync,closeSync,readSync,writeSync,fstatSync} from 'node:fs';
import {resolve} from 'node:path';

// Slot 502 uses the same four-word prefix as the native file device.
export function streams(mem,base){
  const files=new Map(),modes=['r','r+','w','w+','wx','wx+'];
  let next=0,error='';
  function call(frame){
    if(frame.length<4||frame.length>1048580)throw Error('Invalid stream frame');
    const [op,id,lo,hi]=frame,data=frame.subarray(4);
    if(op===0){
      for(let i=0;i<Math.min(data.length,error.length);i++)data[i]=error.charCodeAt(i);
      return error.length;
    }
    if(op===1){
      if(!modes[id])throw Error('Invalid file mode');
      const fd=openSync(resolve(base,mem.text(data)),modes[id]);
      files.set(++next,fd);
      return next;
    }
    if(!files.has(id))throw Error('Invalid file handle');
    const fd=files.get(id);
    const at=(lo>>>0)+hi*4294967296;
    if(at<0||!Number.isSafeInteger(at+data.length))throw RangeError('Invalid file offset');
    switch(op){
      case 2:{
        const bytes=Buffer.allocUnsafe(data.length);
        const count=readSync(fd,bytes,0,bytes.length,at);
        data.set(bytes.subarray(0,count));
        return count;
      }
      case 3:return writeSync(fd,Buffer.from(data),0,data.length,at);
      case 4:{
        const {size}=fstatSync(fd);
        if(!Number.isSafeInteger(size))throw RangeError('File exceeds safe offset range');
        frame[2]=size|0;frame[3]=Math.floor(size/4294967296);return 0;
      }
      case 5:files.delete(id);closeSync(fd);return 0;
      default:throw Error('Unknown stream operation');
    }
  }
  return {
    request(ptr){
      try{return call(mem.view(ptr));}
      catch(e){error=e.message.slice(0,2048).toWellFormed();return -1;}
    },
    close(){
      for(const fd of files.values())closeSync(fd);
      files.clear();
    }
  };
}
