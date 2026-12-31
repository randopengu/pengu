import {performance} from 'node:perf_hooks';

export function timingPorts(mem){
  const clocks=new Map([[1,performance]]);
  function clock(id){
    const instance=clocks.get(id);
    if(!instance)throw Error('Invalid Node performance handle');
    return instance;
  }
  return {
    NodeTiming_performance:()=>1,
    NodeTiming_mark:(id,name)=>{clock(id).mark(mem.string(name));},
    NodeTiming_now:id=>clock(id).now(),
    NodeTiming_clearMarks:id=>clock(id).clearMarks(),
    NodeTiming_clearMark:(id,name)=>clock(id).clearMarks(mem.string(name)),
    NodeTiming_memory:()=>{
      const {rss,heapTotal,heapUsed,external,arrayBuffers}=process.memoryUsage();
      return mem.array([rss,heapTotal,heapUsed,external,arrayBuffers],Float64Array);
    }
  };
}
