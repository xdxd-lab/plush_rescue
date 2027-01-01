import fs from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

// If the runner disappears but the harness survives, reuse the harness's
// normal SIGTERM cleanup. The detached IPC child covers the opposite case.
const runner=process.ppid;
let runnerWatch;
const script=fileURLToPath(import.meta.url);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function identity(pid){
 try{
  const {stdout}=spawnSync('ps',['-o','pgid=','-o','lstart=','-p',String(pid)],{encoding:'utf8'});
  const match=stdout.trim().match(/^(\d+)\s+(.+)$/);
  return match?{pgid:Number(match[1]),started:match[2]}:null;
 }catch{return null;}
}
export function startChromeGuardian(){
 runnerWatch??=setInterval(()=>{
  if(process.ppid===runner)return;
  clearInterval(runnerWatch);
  process.kill(process.pid,'SIGTERM');
 },500).unref();
 const child=spawn(process.execPath,[script,'--guardian'],{stdio:['ignore','ignore','inherit','ipc'],detached:true});
 let stopped=false;
 return {
  arm(pid,profile){
   if(!pid)return null; // spawn errors are reported by the ChildProcess
   const id=identity(pid);
   if(!id||id.pgid!==pid){
    console.warn(`Chrome guardian: process identity unavailable for child ${pid}; parent will retain direct-child cleanup, guardian cannot safely recover its group after parent exit`);
    return null;
   }
   child.send({type:'arm',pid,profile,started:id.started});return id.started;
  },
  async stop(){
   if(stopped)return;stopped=true;
   if(child.connected)child.send({type:'done'});
   await new Promise(resolve=>{if(child.exitCode!==null||child.signalCode!==null)return resolve();child.once('exit',resolve);setTimeout(resolve,1500).unref();});
   if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM');
  },
  recover(){
   // A failed cleanup must not keep the harness alive on an open IPC pipe.
   if(child.connected)child.disconnect();
  },
 };
}

export function groupExists(pid){
 if(!Number.isSafeInteger(pid)||pid<=1)return false;
 try{process.kill(-pid,0);return true;}catch(e){return e.code!=='ESRCH';}
}
export function ownedGroupAlive(pid,started,child=null){
 if(!Number.isSafeInteger(pid)||pid<=1)return false;
 if(child?.pid===pid&&child.exitCode===null&&child.signalCode===null)return true;
 if(!groupExists(pid))return false;
 const id=identity(pid);
 // Once the direct child handle is gone, group existence alone is insufficient:
 // the leader may have exited and its PID may have been reused.
 return identityOwnsGroup(pid,started,id);
}
export function identityOwnsGroup(pid,started,id){
 return Number.isSafeInteger(pid)&&pid>1&&typeof started==='string'&&started.length>0&&
  Boolean(id&&id.pgid===pid&&id.started===started);
}
// The live ChildProcess handle is authoritative for the direct child we spawned.
// A mismatched or unavailable ps start-time read must not block its cleanup.
export function signalBrowser(child,started,signal){
 if(!child?.pid)return;
 if(child.exitCode===null&&child.signalCode===null){
  try{process.kill(-child.pid,signal);}catch{}
 }
}
function signalOwnedGroup(pid,started,signal){
 if(!ownedGroupAlive(pid,started))return false;
 try{process.kill(-pid,signal);return true;}catch{return false;}
}

async function cleanupOwned({pid,profile,started}){
 const signalOwned=(signal)=>signalOwnedGroup(pid,started,signal);
 signalOwned('SIGTERM');
 for(let i=0;i<30&&groupExists(pid);i++)await sleep(100);
 if(groupExists(pid)&&ownedGroupAlive(pid,started))signalOwned('SIGKILL');
 for(let i=0;i<20&&groupExists(pid);i++)await sleep(100);
 if(!groupExists(pid)&&profile&&path.basename(profile).startsWith('plush-')){
  try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});}catch{}
 }else if(groupExists(pid)){
  console.warn(`Chrome guardian: group ${pid} remains or its identity cannot be verified; left profile in place and sent no unverified signal`);
 }
}

if(process.argv[1]===script&&process.argv[2]==='--guardian'){
 let owned=null,done=false;
 process.on('message',message=>{
  if(message?.type==='arm'&&!owned)owned=message;
  if(message?.type==='done'){done=true;process.exit(0);}
 });
 process.once('disconnect',()=>{if(!done&&owned)void cleanupOwned(owned).finally(()=>process.exit(0));else process.exit(0);});
}
