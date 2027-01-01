import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {ownedGroupAlive} from './chrome-guardian.mjs';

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
