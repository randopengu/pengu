#!/usr/bin/env node
// Run a trusted SDK command from the caller's directory. No application-specific imports.
import {resolve} from 'node:path';
import {nodeProgram,main} from './host.mjs';
import {ProgramExit} from './system.mjs';
import {sdk} from './project.mjs';

const input=process.argv.slice(2);
const local=input[0]==='--project';
if(local)input.shift();
const [file,...args]=input;
try{
  const app=await nodeProgram(resolve(file),{args,code:local?process.cwd():sdk});
  try{ main(app); }finally{ app.close(); }
}catch(error){
  if(error instanceof ProgramExit)process.exitCode=error.status;
  else{
    console.error('Pengu: '+error.message);
    if(process.env.PENGU_TRACE)console.error(error.stack);
    process.exitCode=1;
  }
}
