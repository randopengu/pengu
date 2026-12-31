// Browser implementation of the same media imports as the SDL/OpenGL device.
function mediaDevice(canvas, raw, shaders, config) {
  const replay=location.hash==='#test';
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,
    powerPreference:'high-performance',preserveDrawingBuffer:replay});
  if(!gl) throw new Error('This application requires WebGL 2.');
  const words=new DataView(raw), programs=[], locations=[];
  const pcm=audioDevice(raw);
  const f=new Float32Array(1), bits=new Int32Array(f.buffer);
  const real=n=>{bits[0]=n;return f[0];};
  const pack=n=>{f[0]=n;return bits[0];};
  let screen, target, vertices, instances, stride=0, length=0, scratch;
  const input=new Uint8Array(raw);
  let vertexBytes=0,limit=Infinity,total=0;
  function flush(first,count,indexed){
    if(!length || first<0 || count<0 || count>(indexed?total:limit)-first)
      throw Error('Invalid instance draw');
    gl.bindBuffer(gl.ARRAY_BUFFER,instances);
    gl.bufferData(gl.ARRAY_BUFFER,scratch,gl.STREAM_DRAW,0,length);
    gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
    if(indexed)gl.drawElementsInstanced(gl.TRIANGLES,count,gl.UNSIGNED_INT,first*4,length/stride);
    else gl.drawArraysInstanced(gl.TRIANGLES,first,count,length/stride);
    length=0;
  }
  function texture(unit,w,h,layers,offset) {
    const type=layers?gl.TEXTURE_2D_ARRAY:gl.TEXTURE_2D;
    atlas(gl,type,unit);
    const pixels=new Uint8Array(raw,offset,w*h*4*(layers||1));
    if(layers) gl.texImage3D(type,0,gl.RGBA8,w,h,layers,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    else gl.texImage2D(type,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    gl.generateMipmap(type);
  }
  const imports={
    ...mediaSave(config.saveId,replay),
    Media_isReplay:()=>replay?1:0,
    Media_fullscreen:enabled=>{
      if(enabled&&!document.fullscreenElement)document.documentElement.requestFullscreen?.().catch(()=>{});
      else if(!enabled&&document.fullscreenElement)document.exitFullscreen?.().catch(()=>{});
    },
    Media_screenWidth:()=>canvas.width,
    Media_screenHeight:()=>canvas.height,
    Media_resourceSize:()=>raw.byteLength,
    Media_readWord:offset=>words.getInt32(offset,true),
    Media_vertexBuffer(offset,bytes){
      gl.bindVertexArray(gl.createVertexArray());
      vertexBytes=bytes;vertices=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
      gl.bufferData(gl.ARRAY_BUFFER,new Uint8Array(raw,offset,bytes),gl.STATIC_DRAW);
    },
    Media_attribute(slot,n,stride,offset){
      if(total || stride<=0)throw Error("Invalid vertex layout");
      limit=Math.min(limit,Math.floor(vertexBytes/stride));
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot,n,gl.FLOAT,false,stride,offset);
    },
    Media_instanceBuffer(size,capacity){
      if(!vertices || instances || size<4 || size>252 || size%4 || capacity<1 || capacity*size>16777216)
        throw Error('Invalid instance capacity');
      stride=size;scratch=new Uint8Array(size*capacity);
      instances=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,instances);
      gl.bufferData(gl.ARRAY_BUFFER,scratch.byteLength,gl.STREAM_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
    },
    Media_instanceAttribute(slot,n,offset){
      if(!instances || slot<1 || slot>15 || n<1 || n>4 || offset<0 || offset%4 || offset+4*n>stride)
        throw Error('Invalid instance attribute');
      gl.bindBuffer(gl.ARRAY_BUFFER,instances);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot,n,gl.FLOAT,false,stride,offset);
      gl.vertexAttribDivisor(slot,1);gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
    },
    Media_instanceRange(offset,count){
      const bytes=count*stride;
      if(!instances || offset<0 || count<1 || bytes>input.length-offset || bytes>scratch.length-length)
        throw Error('Invalid instance range');
      scratch.set(input.subarray(offset,offset+bytes),length);length+=bytes;
    },
    Media_drawInstances:(first,count)=>flush(first,count,false),
    Media_indexedInstances:(first,count)=>flush(first,count,true),
    Media_elementBuffer(offset,count){
      if(total || !Number.isFinite(limit) || offset<0 || count<1 || count>(input.length-offset)/4)
        throw Error('Invalid index buffer');
      for(let k=0;k<count;k++)if(words.getUint32(offset+4*k,true)>=limit)throw Error('Bad vertex index');
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,input.subarray(offset,offset+count*4),gl.STATIC_DRAW);
      total=count;
    },
    Media_indexedTriangles(first,count){
      if(!total || first<0 || count<0 || count>total-first)throw Error('Invalid index range');
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,first*4);
    },
    Media_texture:texture,
    Media_floatTexture(unit,w,h,offset){
      if(unit<0 || unit>=16 || w<1 || h<1 || w>8192 || h>8192 || offset%4)
        throw Error("Invalid RGBA32F texture");
      const pixels=new Float32Array(raw,offset,w*h*4);
      const type=gl.TEXTURE_2D;
      atlas(gl,type,unit);
      gl.texParameteri(type,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.texParameteri(type,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texImage2D(type,0,gl.RGBA32F,w,h,0,gl.RGBA,gl.FLOAT,pixels);
    },
    Media_program(slot){programs[slot]=program(gl,shaders,config.programs[slot]);},
    Media_useProgram:slot=>gl.useProgram(programs[slot]),
    Media_uniform(slot,key){
      const name=config.uniforms[key];
      const location=gl.getUniformLocation(programs[slot],name);
      if(location===null)throw new Error('Unknown uniform '+name);
      return locations.push(location)-1;
    },
    Media_uniformInt:(id,v)=>gl.uniform1i(locations[id],v),
    Media_vector:(id,a,b,c,d)=>gl.uniform4f(locations[id],a,b,c,d),
    Media_vectorReal:(id,a,b,c,d)=>gl.uniform4f(locations[id],real(a),real(b),real(c),real(d)),
    Media_ratio:(n,d)=>pack(n/d),
    Media_multiply:(a,b)=>pack(real(a)*real(b)),
    Media_renderTo(unit,w,h) {
      if(!screen)screen=framebuffer(gl,unit);
      gl.activeTexture(gl.TEXTURE0+unit);
      target=screen(w,h);
    },
    Media_resolveTarget(){
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.bindTexture(gl.TEXTURE_2D,target);
      gl.generateMipmap(gl.TEXTURE_2D);
    },
    Media_viewport:(x,y,w,h)=>gl.viewport(x,y,w,h),
    Media_clearColor:(r,g,b)=>gl.clearColor(r/1000,g/1000,b/1000,1),
    Media_clear:flags=>gl.clear((flags&1?gl.COLOR_BUFFER_BIT:0)|(flags&2?gl.DEPTH_BUFFER_BIT:0)),
    Media_depthTest:enabled=>enabled?gl.enable(gl.DEPTH_TEST):gl.disable(gl.DEPTH_TEST),
    Media_depthMask:v=>gl.depthMask(!!v),
    Media_blend(mode){
      if(!mode){gl.disable(gl.BLEND);return;}
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA,mode===1?gl.ONE_MINUS_SRC_ALPHA:gl.ONE);
    },
    Media_triangles:(first,count)=>gl.drawArrays(gl.TRIANGLES,first,count),
    Media_enableAudio:pcm.enable,
    Media_playSamples:pcm.play,
    Media_silence:pcm.silence,
    Media_fail:code=>{throw new Error('Resource validation failed '+code);}
  };
  return {imports, error:()=>gl.getError()};
}

// One opt-in key per game. The binary envelope is shared with the native host:
// PGS1, little-endian word count, CRC32 of the payload, then signed i32 words.
function mediaSave(id,replay) {
  const enabled=!replay && typeof id==='string' && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(id);
  const key=enabled?'pengu-media:'+id:'';
  let current=null,stage=null,used=0;
  function crc(bytes){
    let sum=-1;
    for(let i=12;i<bytes.length;i++){
      sum^=bytes[i];
      for(let j=0;j<8;j++)sum=(sum>>>1)^((sum&1)?0xedb88320:0);
    }
    return ~sum;
  }
  function load(store){
    current=null;
    const encoded=store.getItem(key);
    if(encoded===null)return 0;
    if(encoded.length>87400)return -1;
    const raw=atob(encoded);
    if(raw.length<16||raw.length>65548)return -1;
    const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
    const data=new DataView(bytes.buffer);
    const n=data.getUint32(4,true);
    if(data.getUint32(0,true)!==0x31534750||n*4+12!==raw.length||data.getInt32(8,true)!==crc(bytes))return -1;
    current=data;
    return n;
  }
  function commit(store){
    const data=stage;
    stage=null;
    if(!data||used!==data.byteLength)return -1;
    const bytes=new Uint8Array(data.buffer);
    data.setUint32(0,0x31534750,true);
    data.setUint32(4,(used-12)/4,true);
    data.setInt32(8,crc(bytes),true);
    let raw='';
    for(let i=0;i<used;i+=4096)raw+=String.fromCharCode(...bytes.subarray(i,i+4096));
    store.setItem(key,btoa(raw));
    return 1;
  }
  function guarded(action){
    return value=>{
      try{
        if(enabled&&globalThis.localStorage)return action(globalThis.localStorage,value);
      }catch{}
      stage=current=null;
      return -1;
    };
  }
  return {
    Media_saveLoad:guarded(load),
    Media_saveRead:guarded((_,i)=>current&&i>=0&&12+i*4<current.byteLength?current.getInt32(12+i*4,true):0),
    Media_saveBegin:guarded((_,n)=>{
      stage=null;used=12;
      if(n<0||n>16384)return -1;
      if(n)stage=new DataView(new ArrayBuffer(12+n*4));
      return 1;
    }),
    Media_saveWrite:guarded((_,word)=>{
      if(!stage||used>=stage.byteLength){stage=null;return -1;}
      stage.setInt32(used,word,true);used+=4;
      return 1;
    }),
    Media_saveCommit:guarded(commit)
  };
}
