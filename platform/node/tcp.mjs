import net from 'node:net';
import {lookup} from 'node:dns/promises';
import {deadline,handles,waitFor} from './events.mjs';

const sockets=handles(),servers=handles();

function socket(stream){
  // A peer may fail between synchronous Pengu calls.
  stream.on('error',()=>{});
  stream.setNoDelay();
  return stream;
}

async function listen({host,port,ms}){
  const waiting=[];
  const server=net.createServer({pauseOnConnect:true},stream=>{
    if(waiting.length>=64){stream.destroy();return;}
    waiting.push(socket(stream));
  });
  const listener={server,waiting};
  server.on('error',e=>{listener.error=e;});
  const ready=waitFor(server,'listening',ms);
  try{
    server.listen({host,port,backlog:64});
    await ready;
    return {id:servers.add(listener),port:server.address().port};
  }catch(e){server.close();throw e;}
}
async function connect({host,port,ms}){
  const stream=socket(net.createConnection({host,port}));
  try{await waitFor(stream,'connect',ms);return sockets.add(stream);}
  catch(e){stream.destroy();throw e;}
}
function stop({server,waiting}){
  server.close();
  for(const stream of waiting)stream.destroy();
}
function read(stream,count,ms){
  return deadline(ms,finish=>{
    const consume=()=>{
      if(stream.errored)return finish(stream.errored);
      const data=stream.read(Math.min(count,stream.readableLength||count));
      if(data!==null)return finish(null,Array.from(data));
      if(stream.readableEnded||stream.destroyed)finish(null,[]);
    };
    const events=['readable','end','error','close'];
    for(const event of events)stream.on(event,consume);
    consume();
    return ()=>{for(const event of events)stream.off(event,consume);};
  });
}

export default async function tcp(operation,args){
  const {id,ms}=args;
  switch(operation){
    case 'lookup':return deadline(ms,finish=>{
      lookup(args.host,{all:true,family:args.family}).then(
        rows=>finish(null,rows.map(row=>row.address)),finish);
    });
    case 'listen':return listen(args);
    case 'stop':return stop(servers.take(id));
    case 'accept':{
      const s=servers.get(id);
      if(s.error)throw s.error;
      if(!s.waiting.length)await waitFor(s.server,'connection',ms);
      return sockets.add(s.waiting.shift());
    }
    case 'connect':return connect(args);
    case 'read':return read(sockets.get(id),args.count,ms);
    case 'write':{
      const stream=sockets.get(id);
      try{await deadline(ms,finish=>{stream.write(Buffer.from(args.bytes),finish);});}
      catch(e){stream.destroy();throw e;}
      return;
    }
    case 'close':return void sockets.take(id).destroy();
    default:throw Error('Unknown TCP operation');
  }
}
export function close(){
  for(const s of servers.all())stop(s);
  for(const stream of sockets.all())stream.destroy();
  sockets.clear();servers.clear();
}
