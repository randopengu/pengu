import {createRequire} from 'node:module';
import {input,output,bind,column} from './values.mjs';
const require=createRequire(import.meta.url);

export function sqlite(mem){
  const databases=new Map(),statements=new Map();
  let next=0,error='';
  function put(map,item){
    map.set(++next,item);
    return next;
  }
  function get(map,id){
    const item=map.get(id);
    if(!item)throw Error('Invalid or closed SQLite handle');
    return item;
  }
  function reset(s){
    if(s.iter)s.iter.return();
    s.iter=null;
    s.row=null;
    s.done=false;
  }
  function step(s){
    if(s.done)throw Error('Call reset before stepping again');
    try{
      s.iter??=s.sql.iterate(...s.values);
      const {done,value}=s.iter.next();
      s.row=done?null:value;
      s.done=done;
      if(done)s.iter=null;
      return done?0:1;
    }catch(e){
      s.row=null;
      s.done=true;
      throw e;
    }
  }
  function request(frame){
    if(frame.length<3)throw Error('Invalid SQLite request');
    const [op,id,i]=frame,data=frame.subarray(3);
    if(op===0)return output(data,error);
    if(op===1){
      const path=input(mem,data);
      if(!path)throw Error('Empty database path');
      const {DatabaseSync}=require('node:sqlite');
      return put(databases,new DatabaseSync(path,{enableForeignKeyConstraints:true}));
    }
    if(op===2){
      const db=get(databases,id);
      for(const s of statements.values())if(s.db===db)throw Error('Finalize open statements before close');
      db.close();
      databases.delete(id);
      return 0;
    }
    if(op===3){
      const db=get(databases,id),text=input(mem,data);
      const sql=db.prepare(text);
      if(text.slice(sql.sourceSQL.length).trim())throw Error('Expected one SQL statement');
      if(!sql.setReturnArrays)throw Error('SQLite requires Node 22.16+ with setReturnArrays');
      sql.setReturnArrays(true);
      sql.setReadBigInts(true);
      return put(statements,{db,sql,values:[],iter:null,row:null,done:false});
    }
    const s=get(statements,id);
    if(op===4||op===5){
      reset(s);
      if(op===4)statements.delete(id);
      return 0;
    }
    if(op>=6&&op<=11){
      if(s.iter||s.done)throw Error('Call reset before binding');
      if(op===6){s.values=[];return 0;}
      if(i<1||i>32766)throw Error('Invalid parameter index');
      const value=bind(mem,op,data);
      while(s.values.length<i)s.values.push(null);
      s.values[i-1]=value;
      return 0;
    }
    if(op===12)return step(s);
    if(op===13)return s.sql.columns().length;
    if(op===14){
      const col=s.sql.columns()[i];
      if(!col)throw Error('Invalid column index');
      return output(data,col.name);
    }
    if(op<15||op>19)throw Error('Invalid SQLite operation');
    if(!s.row)throw Error('No current row');
    if(i<0||i>=s.row.length)throw Error('Invalid column index');
    return column(op,data,s.row[i]);
  }
  return {
    request(ptr){
      try{return request(mem.view(ptr));}
      catch(e){error=String(e.message).replaceAll('\0',' ').slice(0,2048).toWellFormed();return -1;}
    },
    close(){
      for(const s of statements.values())reset(s);
      statements.clear();
      for(const db of databases.values())db.close();
      databases.clear();
    }
  };
}
