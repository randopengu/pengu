// Serve only the fixture paths supplied by the Pengu test. Media elements
// issue byte range requests when seeking inside large files.
import {createServer} from 'node:http';
import {statSync,createReadStream} from 'node:fs';

export function fixtures(routes){
  return createServer((req,res)=>{
    const key=req.url.split('?')[0];
    if(!Object.hasOwn(routes,key))return res.writeHead(404).end();
    const [file,type]=routes[key];
    const size=statSync(file).size;
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??'');
    const start=range?Number(range[1]):0;
    const end=range?.[2]?Math.min(Number(range[2]),size-1):size-1;
    if(range&&(start>=size||end<start)){
      return res.writeHead(416,{'Content-Range':'bytes */'+size}).end();
    }
    if(range)res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size);
    res.writeHead(range?206:200,{'Accept-Ranges':'bytes','Content-Length':end-start+1,'Content-Type':type});
    if(req.method==='HEAD'||!size)return res.end();
    const stream=createReadStream(file,{start,end});
    res.on('close',()=>stream.destroy());
    stream.on('error',()=>res.destroy()).pipe(res);
  });
}
