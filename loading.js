// The links in index.html are the sole schedule. Deferred links have no
// relationship until their tier starts, so the preload scanner skips them.
export function scheduleDetails(install){
 const pending=new Set(document.querySelectorAll('link[data-tier="early"],link[data-tier="later"]'));
 const active=new Set();
 let connection=0;
 async function request(link,attempt=0){
  if(!pending.has(link)||active.has(link))return;
  active.add(link);
  const started=connection;
  const path=link.getAttribute('href');
  if(!/^[a-z-]+\.js$/.test(path)){active.delete(link);return;}
  const url='./'+path+(attempt?'?retry='+attempt:'');
  const hint=document.createElement('link');
  try{
   // Reuse the browser's module map. A fresh URL on retry bypasses cached failures.
   hint.rel='modulepreload';hint.fetchPriority='low';hint.href=url;
   document.head.append(hint);
   const module=await import(url);
   install(module);
   pending.delete(link);
  }catch(error){
   console.warn('Optional artwork unavailable',path,error);
   // Reconnection can precede rejection of an already in-flight request.
   if(connection!==started)queueMicrotask(()=>request(link,Date.now()));
   else if(attempt===0)setTimeout(()=>request(link,1),1000);
  }finally{hint.remove();active.delete(link);}
 }
 function start(tier){
  for(const link of pending)if(link.dataset.tier===tier)request(link);
 }
 start('early');
 const later=()=>start('later');
 if(window.requestIdleCallback)window.requestIdleCallback(later,{timeout:2000});
 else setTimeout(later,500);
 window.addEventListener('online',()=>{
  connection++;
  for(const link of pending)request(link,Date.now());
 });
}
