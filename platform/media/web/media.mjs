// Browser implementation of the same media imports as the SDL/OpenGL device.
function mediaDevice(canvas, raw, shaders, config) {
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,
    powerPreference:'high-performance',preserveDrawingBuffer:location.hash==='#test'});
  if(!gl) throw new Error('This application requires WebGL 2.');
  const words=new DataView(raw), programs=[], locations=[];
  const pcm=audioDevice(raw);
  const f=new Float32Array(1), bits=new Int32Array(f.buffer);
  const real=n=>{bits[0]=n;return f[0];};
  const pack=n=>{f[0]=n;return bits[0];};
  let screen, target;
  function texture(unit,w,h,layers,offset) {
    const type=layers?gl.TEXTURE_2D_ARRAY:gl.TEXTURE_2D;
    atlas(gl,type,unit);
    const pixels=new Uint8Array(raw,offset,w*h*4*(layers||1));
    if(layers) gl.texImage3D(type,0,gl.RGBA8,w,h,layers,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    else gl.texImage2D(type,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    gl.generateMipmap(type);
  }
  const imports={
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
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER,new Uint8Array(raw,offset,bytes),gl.STATIC_DRAW);
    },
    Media_attribute(slot,n,stride,offset){
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot,n,gl.FLOAT,false,stride,offset);
    },
    Media_texture:texture,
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
