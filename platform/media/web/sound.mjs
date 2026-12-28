// A gesture unlocks Web Audio. Pengu chooses which PCM range to play.
function audioDevice(data) {
  let ctx, rate, gain, voices;
  const clips = new Map(), active = new Set();
  function enable(hz, count, volume) {
    if (!window.AudioContext) return 0;
    if (!ctx) ctx = new AudioContext({latencyHint:'interactive'});
    rate=hz; voices=count; gain=volume/1000;
    if (ctx.state==='suspended') ctx.resume().catch(()=>{});
    return 1;
  }
  function play(offset, length) {
    if (!ctx) throw new Error('Audio is disabled');
    const key=offset+':'+length+':'+rate;
    if (!clips.has(key)) {
      const pcm=new Int16Array(data,offset,length);
      const clip=ctx.createBuffer(1,length,rate);
      const samples=clip.getChannelData(0);
      for (let i=0;i<length;i++) samples[i]=pcm[i]*gain/32768;
      clips.set(key,clip);
    }
    if (active.size>=voices) {
      const first=active.values().next().value;
      first.stop();
      active.delete(first);
    }
    const src=ctx.createBufferSource();
    src.buffer=clips.get(key);
    src.connect(ctx.destination);
    active.add(src);
    src.onended=()=>active.delete(src);
    src.start();
  }
  function silence() {
    for(const src of active) src.stop();
    active.clear();
  }
  return {enable, play, silence};
}
