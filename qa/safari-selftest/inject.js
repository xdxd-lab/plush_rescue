(()=>{const L=window.__log={errors:[],startStates:[],lost:0};
const e0=console.error;console.error=(...a)=>{L.errors.push('console: '+a.map(String).join(' ').slice(0,400));e0(...a);};
addEventListener('error',e=>L.errors.push('error: '+(e.message||e.target?.src||e.target?.href)),true);
addEventListener('unhandledrejection',e=>L.errors.push('rejection: '+(e.reason?.stack||e.reason)));
addEventListener('webglcontextlost',()=>L.lost++,true);
L.focus=[];for(const t of ['blur','focus'])addEventListener(t,e=>{if(e.target===window)L.focus.push(t+'@'+Math.round(performance.now()))});document.addEventListener('visibilitychange',()=>L.focus.push(document.visibilityState+'@'+Math.round(performance.now())));
const mo=new MutationObserver(()=>{const b=document.querySelector('#start');if(!b)return;const s=b.disabled+'|'+(document.querySelector('#startLabel')?.textContent||'');if(L.startStates.at(-1)!==s)L.startStates.push(s);});
mo.observe(document,{subtree:true,childList:true,attributes:true,characterData:true});
if(window.top===window){ // manual run: log what the player does, no gameplay changes
 let last='';const post=d=>fetch('/__manual',{method:'POST',body:JSON.stringify(d)}).catch(()=>{});
 post({kind:'open',ua:navigator.userAgent,w:innerWidth,h:innerHeight,dpr:devicePixelRatio});
 const snap=ev=>{const q=window.__PLUSH_QA__;if(!q)return;const a=q.audio,m=a.music||{},d={status:q.game.status,ctx:a.state?.context,song:m.song,mode:m.mode,voices:m.voices>0,muted:q.settings.muted,hidden:document.hidden,audioErr:String(a.state?.lastError??''),errors:L.errors.length,lost:L.lost,w:innerWidth,h:innerHeight};const k=JSON.stringify(d);if(ev||k!==last){last=k;post({kind:ev||'state',t:+q.game.time.toFixed(1),...d,errs:L.errors.slice(-3)});}};
 setInterval(snap,500);document.addEventListener('visibilitychange',()=>snap('visibility'));
 let drag=0;addEventListener('pointerdown',e=>{drag=0;if(e.isTrusted)snap('down:'+e.pointerType+':'+(e.target.id||e.target.className?.baseVal||e.target.className||e.target.tagName));},true);
 addEventListener('pointermove',e=>{if(e.buttons)drag++;},true);addEventListener('pointerup',e=>{const s=window.__PLUSH_QA__?.input;snap('up:'+e.pointerType+':moves'+drag);},true);
}})();
