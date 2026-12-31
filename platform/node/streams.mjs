import {openSync,closeSync,readSync,writeSync,fstatSync,unlinkSync,opendirSync} from 'node:fs';
import {isAbsolute,sep} from 'node:path';

// Slot 502 uses the same four-word prefix as the native file device.
export function streams(mem,base){
  const files=new Map(),modes=['r','r+','w','w+','wx','wx+'];
  const dirs=new Map(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  let next=0,error='';
  function filePath(data){
    if(!data.length||data.some(c=>c<=0||c>65535))throw Error('Invalid file path');
    const path=mem.text(data);
    if(!path.isWellFormed())throw Error('Invalid file path');
    // Keep trailing separators and resolve ".." after symlinks in the OS.
    return isAbsolute(path)?path:base+sep+path;
  }
  function directory(op,id,data){
    if(op===7){
      const dir=opendirSync(filePath(data),{bufferSize:1,encoding:'buffer'});
      dirs.set(++next,dir);
      return next;
    }
    const dir=dirs.get(id);
    if(!dir)throw Error('Invalid or closed directory handle');
    if(op===9){dirs.delete(id);dir.closeSync();return 0;}
    const entry=dir.readSync();
    if(entry===null)return 0;
    const name=decoder.decode(entry.name);
    if(name.length>data.length)throw Error('Directory entry exceeds buffer');
    for(let i=0;i<name.length;i++)data[i]=name.charCodeAt(i);
    return name.length;
  }
  function call(frame){
    if(frame.length<4||frame.length>1048580)throw Error('Invalid stream frame');
    const [op,id,lo,hi]=frame,data=frame.subarray(4);
    if(op===0){
      for(let i=0;i<Math.min(data.length,error.length);i++)data[i]=error.charCodeAt(i);
      return error.length;
    }
    if((op===1||op===7)&&(dirs.size+files.size>=256||next===2147483647))
      throw Error('File handle limit');
    if(op>=7&&op<=9)return directory(op,id,data);
    if(op===6){
      unlinkSync(filePath(data));
      return 0;
    }
    if(op===1){
      if(!modes[id])throw Error('Invalid file mode');
      const fd=openSync(filePath(data),modes[id]);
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
      for(const dir of dirs.values())try{dir.closeSync();}catch{}
      dirs.clear();
      for(const fd of files.values())closeSync(fd);
      files.clear();
    }
  };
}
