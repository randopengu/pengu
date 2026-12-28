import http from 'node:http';
import https from 'node:https';
import {EventEmitter} from 'node:events';
import {deadline,handles,waitFor} from './events.mjs';

const listeners=handles(),requests=handles(),clients=handles();

function headers(pairs){
  const result=Object.create(null);
  for(let i=0;i<pairs.length;i+=2){
    const key=pairs[i].toLowerCase();
    (result[key]??=[]).push(pairs[i+1]);
  }
  return result;
}

function collect(stream,limit,done){
  let total=0;
  const chunks=[];
  stream.on('error',done);
  stream.on('data',chunk=>{
    total+=chunk.length;
    if(total>limit){
      done(Error('HTTP body exceeds limit'));
      stream.destroy();
    }else chunks.push(chunk);
  });
  stream.once('end',()=>done(null,Array.from(Buffer.concat(chunks))));
}

function send({method,url,fields,bytes,ms,limit}){
  const target=new URL(url);
  const agent=target.protocol==='https:'?https:http;
  const job={};
  job.reply=deadline(ms,done=>{
    const req=agent.request(target,{method,agent:false,headers:headers(fields)},res=>{
      collect(res,limit,(err,body)=>done(err,{body,status:res.statusCode,fields:res.rawHeaders}));
    });
    job.cancel=()=>req.destroy(Error('HTTP request cancelled'));
    req.on('error',done);
    req.end(Buffer.from(bytes));
    return ()=>req.destroy();
  }).then(value=>({value}),error=>({error}));
  return clients.add(job);
}

function incoming(listener,req,res){
  if(listener.active.size>=32){res.destroy();return;}
  const entry={res,listener};
  listener.active.add(entry);
  const timer=setTimeout(()=>res.destroy(),listener.ms);
  res.on('error',()=>res.destroy());
  res.on('close',()=>{
    clearTimeout(timer);
    listener.active.delete(entry);
    const i=listener.queue.indexOf(entry);
    if(i>=0)listener.queue.splice(i,1);
    if(entry.id)requests.take(entry.id);
  });
  collect(req,listener.limit,(error,body)=>{
    if(error||res.destroyed){res.destroy();return;}
    entry.message={body,method:req.method,path:req.url,fields:req.rawHeaders};
    listener.queue.push(entry);
    listener.events.emit('request');
  });
}
async function listen({host,port,limit,ms,ttl}){
  const listener={queue:[],active:new Set(),events:new EventEmitter(),limit,ms:ttl};
  const server=http.createServer({requestTimeout:ttl,headersTimeout:ttl},(req,res)=>incoming(listener,req,res));
  listener.server=server;
  server.maxConnections=64;
  server.setTimeout(ttl,socket=>socket.destroy());
  server.on('error',e=>{listener.error=e;});
  const ready=waitFor(server,'listening',ms);
  try{
    server.listen({host,port});
    await ready;
    return {id:listeners.add(listener),port:server.address().port};
  }catch(e){server.close();throw e;}
}
function stop(listener){
  listener.server.close();
  listener.server.closeAllConnections();
}
async function respond({id,status,fields,bytes,ms}){
  const entry=requests.take(id);
  entry.id=0;
  const {res}=entry;
  try{
    res.writeHead(status,fields);
    await deadline(ms,done=>{res.end(Buffer.from(bytes),done);});
  }catch(e){res.destroy();throw e;}
}
export default async function service(method,args){
  switch(method){
    case 'start':return send(args);
    case 'receive':{
      const job=clients.take(args.id);
      try{
        const reply=await deadline(args.ms,done=>{job.reply.then(result=>done(null,result));});
        if(reply.error)throw reply.error;
        return reply.value;
      }catch(e){job.cancel?.();throw e;}
    }
    case 'cancel':return void clients.take(args.id).cancel?.();
    case 'listen':return listen(args);
    case 'stop':return stop(listeners.take(args.id));
    case 'accept':{
      const listener=listeners.get(args.id);
      if(listener.error)throw listener.error;
      if(!listener.queue.length)await waitFor(listener.events,'request',args.ms);
      const entry=listener.queue.shift();
      entry.id=requests.add(entry);
      return {...entry.message,id:entry.id};
    }
    case 'respond':return respond(args);
    default:throw Error('Unknown HTTP operation');
  }
}
export function close(){
  for(const job of clients.all())job.cancel?.();
  for(const listener of listeners.all())stop(listener);
  clients.clear();listeners.clear();
}
