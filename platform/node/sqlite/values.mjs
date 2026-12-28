// Each frame is [operation, handle, parameter/column, ...payload].
// Text is UTF-16, blobs use one int per byte. Never retain a view into Wasm.
export function output(dst,value){
  if(typeof value==='string'){
    if(value.includes('\0')||!value.isWellFormed())
      throw Error('Expected valid Pengu text, use CAST(value AS BLOB) for bytes');
    if(dst.length){
      if(dst.length!==value.length)throw Error('Invalid text buffer size');
      for(let i=0;i<dst.length;i++)dst[i]=value.charCodeAt(i);
    }
  }else if(dst.length){
    if(dst.length!==value.length)throw Error('Invalid blob buffer size');
    dst.set(value);
  }
  return value.length;
}
export function input(mem,data){
  if(data.some(x=>x<=0||x>65535))throw Error('Invalid text');
  const value=mem.text(data);
  if(!value.isWellFormed())throw Error('Invalid UTF-16');
  return value;
}
function pair(data){
  if(data.length!==2)throw Error('Expected a 64-bit payload');
  const view=new DataView(new ArrayBuffer(8));
  view.setInt32(0,data[0]);
  view.setInt32(4,data[1]);
  return view;
}
export function bind(mem,op,data){
  switch(op){
    case 7:return null;
    case 8:return pair(data).getBigInt64(0);
    case 9:return pair(data).getFloat64(0);
    case 10:return input(mem,data);
    case 11:
      if(data.some(b=>b<0||b>255))throw Error('Expected byte values in 0..255');
      return Uint8Array.from(data);
  }
}
export function column(op,data,value){
  const type=value===null?5:typeof value==='bigint'?1:typeof value==='number'?2:
    typeof value==='string'?3:4;
  if(op===15)return type;
  if(op-15!==type)throw Error('SQLite column type mismatch');
  if(type>=3)return output(data,value);
  const view=pair(data);
  if(type===1)view.setBigInt64(0,value);
  else view.setFloat64(0,value);
  data[0]=view.getInt32(0);
  data[1]=view.getInt32(4);
  return 0;
}
