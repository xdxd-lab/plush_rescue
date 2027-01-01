import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {groupExists,ownedGroupAlive,identityOwnsGroup,signalBrowser,startChromeGuardian} from './chrome-guardian.mjs';

test('group identity requires the exact observed pid, start time, and process group',()=>{
 const expected={pgid:4321,started:'Thu Jan  1 00:00:01 1970'};
 assert.equal(identityOwnsGroup(4321,expected.started,expected),true);
 assert.equal(identityOwnsGroup(4321,'Thu Jan  1 00:00:02 1970',expected),false,'a reused PID must not pass');
 assert.equal(identityOwnsGroup(4321,null,expected),false,'unknown start time cannot authorize group signaling');
 assert.equal(identityOwnsGroup(4321,expected.started,{...expected,pgid:4322}),false,'a different process group must not pass');
 assert.equal(identityOwnsGroup(4321,expected.started,null),false,'unavailable identity cannot authorize group signaling');
});

test('a live direct child remains cleanable when the start-time read is unavailable or disagrees',async t=>{
 const child=spawn(process.execPath,['-e','setTimeout(()=>process.exit(0),15000)'],{detached:true,stdio:'ignore'});
 t.after(()=>{if(child.exitCode===null&&child.signalCode===null)try{process.kill(-child.pid,'SIGKILL');}catch{}});
 assert.equal(ownedGroupAlive(child.pid,'unavailable-start-time',child),true);
 assert.equal(groupExists(child.pid),true,'the detached group exists while its leader runs');
 signalBrowser(child,'unavailable-start-time','SIGTERM');
 const exited=await new Promise(resolve=>{const timer=setTimeout(()=>resolve(false),3000);child.once('exit',()=>{clearTimeout(timer);resolve(true);});});
 assert.equal(exited,true,'the process that spawned the child must be able to clean up that child');
 assert.equal(groupExists(child.pid),false,'cleanup verification must wait for the entire group to disappear');
});

test('arm returns null without ps, warns, and the parent still cleans its live child',async t=>{
 const moduleUrl=new URL('./chrome-guardian.mjs',import.meta.url).href;
 const source=`import {spawn} from 'node:child_process';import {startChromeGuardian,signalBrowser} from ${JSON.stringify(moduleUrl)};
 const guardian=startChromeGuardian();const child=spawn(process.execPath,['-e','setTimeout(()=>process.exit(0),15000)'],{detached:true,stdio:'ignore'});
 const warnings=[];const original=console.warn;console.warn=(message)=>warnings.push(String(message));const started=guardian.arm(child.pid,'/tmp/plush-arm-null-profile');console.warn=original;
 signalBrowser(child,started,'SIGTERM');await new Promise(resolve=>child.once('exit',resolve));await guardian.stop();
 console.log(JSON.stringify({started,warnings}));`;
 const emptyPath=fs.mkdtempSync(path.join(os.tmpdir(),'plush-no-ps-'));
 t.after(()=>fs.rmSync(emptyPath,{recursive:true,force:true}));
 const parent=spawn(process.execPath,['--input-type=module','-e',source],{env:{...process.env,PATH:emptyPath},stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';parent.stdout.setEncoding('utf8').on('data',s=>stdout+=s);parent.stderr.setEncoding('utf8').on('data',s=>stderr+=s);
 const result=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('arm-null fixture timed out: '+stderr)),8000);parent.once('close',(code,signal)=>{clearTimeout(timer);resolve({code,signal});});});
 assert.deepEqual(result,{code:0,signal:null},`arm-null fixture failed: ${JSON.stringify(result)} ${stderr}`);
 const report=JSON.parse(stdout.trim().split('\n').at(-1));
 assert.equal(report.started,null);
 assert.match(report.warnings.join('\n'),/identity unavailable/);
});

test('an exited group leader with an unverifiable identity does not authorize signaling helpers',async t=>{
 const leader=spawn('/bin/sh',['-c','sleep 1 >/dev/null & echo $!; exit 0'],{detached:true,stdio:['ignore','pipe','ignore']});
 let stdout='';leader.stdout.setEncoding('utf8').on('data',s=>stdout+=s);
 await new Promise(resolve=>leader.once('close',resolve));
 const helperPid=Number(stdout.trim());assert.ok(Number.isSafeInteger(helperPid)&&helperPid>1,'fixture helper pid captured');
 assert.equal(groupExists(leader.pid),true,'helper keeps the original process group alive');
 assert.equal(ownedGroupAlive(leader.pid,null),false,'no start-time evidence means no group signal authorization');
 signalBrowser(leader,null,'SIGKILL');
 try{process.kill(helperPid,0);}catch(error){assert.fail(`helper was signaled despite missing identity: ${error.code}`);}
 const deadline=Date.now()+4000;while(groupExists(leader.pid)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
 assert.equal(groupExists(leader.pid),false,'natural helper exit is observed before cleanup is considered complete');
});

test('guardian cleans its Chrome group and profile when the IPC parent disappears',async t=>{
 const ps=spawnSync('ps',['-o','pid=','-p',String(process.pid)],{encoding:'utf8'});
 if(ps.error||ps.status!==0)return t.skip('ps ownership evidence is unavailable in this sandbox');
 const moduleUrl=new URL('./chrome-guardian.mjs',import.meta.url).href;
 const source=`import fs from 'node:fs';import {spawn} from 'node:child_process';import {startChromeGuardian} from ${JSON.stringify(moduleUrl)};
 const profile=fs.mkdtempSync(${JSON.stringify(path.join(os.tmpdir(),'plush-guardian-test-'))});
 const guardian=startChromeGuardian();const chrome=spawn(process.execPath,['-e','setTimeout(()=>process.exit(0),15000)'],{detached:true,stdio:'ignore'});
 const started=guardian.arm(chrome.pid,profile);console.log(JSON.stringify({pid:chrome.pid,profile,started}));setTimeout(()=>process.kill(process.pid,'SIGKILL'),150);`;
 const parent=spawn(process.execPath,['--input-type=module','-e',source],{stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';parent.stdout.setEncoding('utf8').on('data',s=>stdout+=s);parent.stderr.setEncoding('utf8').on('data',s=>stderr+=s);
 const result=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('parent death fixture timed out: '+stderr)),10000);parent.once('close',(code,signal)=>{clearTimeout(timer);resolve({code,signal});});});
 assert.equal(result.signal,'SIGKILL',`fixture parent did not die as requested: ${JSON.stringify(result)} ${stderr}`);
 const launched=JSON.parse(stdout.trim().split('\n')[0]);
 t.after(()=>{
  if(ownedGroupAlive(launched.pid,launched.started))try{process.kill(-launched.pid,'SIGTERM');}catch{}
  fs.rmSync(launched.profile,{recursive:true,force:true});
 });
 const deadline=Date.now()+8000;while(fs.existsSync(launched.profile)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(fs.existsSync(launched.profile),false,'guardian did not remove the owned temporary profile');
 try{process.kill(-launched.pid,0);assert.fail(`owned process group ${launched.pid} remains`);}catch(error){if(error.code!=='ESRCH')throw error;}
});
