// hud.js on its own: change-only writes, notice priority and feedback timers.
// The DOM smoke checks the full HUD against a real game. Run: node --test qa/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHud,HUD_IDS} from '../hud.js';

function page(){
 const writes=[],nodes=new Map();
 const node=name=>{
  const el={name,_text:'',_class:'',attrs:{},style:{setProperty(k,v){writes.push([name,'style',k,v]);}},classList:{set:new Set(),toggle(c,on){writes.push([name,'class',c,on]);on?this.set.add(c):this.set.delete(c);}},
   setAttribute(k,v){writes.push([name,'attr',k,v]);this.attrs[k]=v;}};
  Object.defineProperty(el,'textContent',{get(){return this._text;},set(v){writes.push([name,'text',v]);this._text=v;}});
  Object.defineProperty(el,'className',{get(){return this._class;},set(v){writes.push([name,'className',v]);this._class=v;}});
  return el;
 };
 const doc={querySelector:s=>{if(!nodes.has(s))nodes.set(s,node(s));return nodes.get(s);},querySelectorAll:()=>[]};
 return {doc,writes,nodes};
}

test('looks up every permanent HUD node once and writes a value only when it changes',()=>{
 const p=page(),h=createHud({doc:p.doc,heroNames:{}});
 for(const id of HUD_IDS)assert.ok(h.els[id],id);for(const key of ['loadout','rescues','root'])assert.ok(h.els[key],key);
 h.text(h.els.timer,'0:01');h.text(h.els.timer,'0:01');h.cls(h.els.game,'hint-done',1);h.cls(h.els.game,'hint-done',true);h.attr(h.els.hearts,'role','img');h.attr(h.els.hearts,'role','img');
 assert.deepEqual(p.writes,[['#timer','text','0:01'],['#game','class','hint-done',true],['#hearts','attr','role','img']]);
 h.text(h.els.timer,'0:02');assert.deepEqual(p.writes.at(-1),['#timer','text','0:02']);
});

test('a notice is not replaced by a lower-priority one while it shows; it clears when its time is up',()=>{
 const p=page(),h=createHud({doc:p.doc,heroNames:{}}),notice=h.els.notice;
 h.showNotice('大首領來襲！','warn',3,3);h.showNotice('獲得技能','good',2,1);
 assert.equal(notice.textContent,'大首領來襲！');assert.equal(notice.className,'show warn');assert.equal(h.noticeTimer,3);
 h.tick(3);assert.equal(h.noticeTimer,0);assert.equal(notice.className,'');
 h.showNotice('獲得技能','good',2,1);assert.equal(notice.textContent,'獲得技能','shown once the banner expired');
 h.expireNotice();h.showNotice('x','good',1,0);assert.equal(notice.textContent,'x');
 h.resetFeedback();assert.equal(notice.textContent,'');assert.equal(h.noticeTimer,0);
});

test('hurt and rescue feedback last .5 s and .32 s; a dialog clears the hurt flash at once',()=>{
 const p=page(),h=createHud({doc:p.doc,heroNames:{}}),{vignette,rescues}=h.els;
 h.hurt();h.bump();h.tick(.1);assert.ok(vignette.classList.set.has('hurt'));assert.ok(rescues.classList.set.has('bump'));
 h.tick(.25);assert.ok(vignette.classList.set.has('hurt'));assert.ok(!rescues.classList.set.has('bump'));
 h.clearHurt();assert.ok(!vignette.classList.set.has('hurt'));
});

test('sync formats only on input changes, yet the DOM always matches a fresh HUD given the same boss arrivals',async()=>{
 const {Game}=await import('../core.js');
 function seeded(s){return()=>((s=Math.imul(s^s>>>15,1|s)+0x6D2B79F5|0)>>>0)/4294967296;}
 // A fake page keeping each node's final text, properties, attributes, styles and classes.
 function statePage(){
  const nodes=new Map();
  const node=()=>{const st={};const el={style:{setProperty(k,v){st['style:'+k]=v;}},classList:{toggle(c,on){st['class:'+c]=on;}},setAttribute(k,v){st['attr:'+k]=v;},st};
   for(const k of ['textContent','className','innerHTML','hidden','title','disabled'])Object.defineProperty(el,k,{set(v){st[k]=v;},get(){return st[k];}});return el;};
  return {nodes,doc:{querySelector:s=>{if(!nodes.has(s))nodes.set(s,node());return nodes.get(s);},querySelectorAll:()=>[]}};
 }
 // A hidden boss panel or two-handed bar keeps its last text by design; compare it only while shown.
 const inside={'#bossPanel':['#bossName','#bossHp','#bossFill','#bossTrack'],'#bossSecond':['#bossName2','#bossHp2','#bossFill2','#bossTrack2'],'#twoHandedBar':['#twoHandedName']};
 const hiddenInside=page=>Object.entries(inside).flatMap(([box,ids])=>page.nodes.get(box).st.hidden?ids:[]);
 const snapshot=page=>{const skip=hiddenInside(page);return Object.fromEntries([...page.nodes].filter(([k])=>!skip.includes(k)).map(([k,el])=>[k,el.st]));};
 const live=statePage(),h=createHud({doc:live.doc,heroNames:{pudding:'布丁狗',polar:'北極熊'}});
 const pairs=[];
 let g=new Game({random:seeded(23),map:2,heroId:'pudding'});g.start();let checks=0;
 for(let frame=0;frame<24000;frame++){
  if(frame===12000){pairs.length=0;g=new Game({random:seeded(24),map:0,heroId:'polar'});g.start();}
  if(g.status==='upgrade')g.upgrade(g.upgradeChoices[frame%g.upgradeChoices.length]);
  else if(g.status==='pickup')g.resolvePickup(frame%3!==0);
  else if(g.status==='running'){g.invuln=1;g.step(1/60,{x:Math.sin(frame/200),z:Math.cos(frame/170)});if(frame%900===450&&g.twoHandedWeapon)g.toggleTwoHanded();}
  h.sync(g);
  // Letter assignment depends on which boss survived a replacement. Replay
  // only pair changes, then compare every visible field against current state.
  const bosses=g.enemies.filter(e=>e.boss);
  if(bosses.length===2&&bosses.some(e=>!pairs.at(-1)?.includes(e)))pairs.push(bosses);
  if(frame%400===399){
   const fresh=statePage(),ref=createHud({doc:fresh.doc,heroNames:{pudding:'布丁狗',polar:'北極熊'}});
   for(const enemies of pairs)ref.sync(Object.assign(Object.create(g),{enemies}));
   ref.sync(g);assert.deepEqual(snapshot(live),snapshot(fresh),'frame '+frame);checks++;
  }
 }
 assert.equal(checks,60);
});

test('boss rows keep identity and replay only live arrivals after a wave',async()=>{
 const {Game}=await import('../core.js');
 const g=new Game(),h=createHud({doc:page().doc,heroNames:{}});
 g.start();g.spawnBoss('mini',1);g.spawnBoss('big',3);
 const [mini,big]=g.enemies.filter(e=>e.boss);
 g.rush={};h.bossArrival(mini);h.bossArrival(big);h.sync(g);
 assert.match(h.els.notice.textContent,/衝鋒/);
 assert.match(h.els.bossName.textContent,/甲 星冠/);
 assert.match(h.els.bossName2.textContent,/乙 補丁/);
 assert.equal(h.els.bossHp2.textContent,'96 / 96');
 g.rush=null;g.rescueEnemy(mini);g.spawnBoss('mini',2);g.airborne=[{}];h.sync(g);
 assert.match(h.els.notice.textContent,/空降/);
 g.airborne=[];h.sync(g);assert.match(h.els.notice.textContent,/大首領/);
 h.tick(3);h.sync(g);assert.equal(h.noticeTimer,0);
 g.rescueEnemy(big);h.sync(g);assert.equal(h.els.bossSecond.hidden,true);
 assert.match(h.els.bossName.textContent,/^小首領/);
 g.spawnBoss('mini',4);g.enemies.reverse();h.sync(g);
 assert.equal(h.els.bossHp2.textContent,'144 / 144');
 assert.equal(h.els.bossHp.textContent,'192 / 192');
 h.bossArrival(g.enemies[0]);h.resetFeedback();h.sync(g);assert.equal(h.noticeTimer,0);
});

test('coincident crowns separate their badges, a lone boss has none',async()=>{
 const {Game}=await import('../core.js');
 const view=page(),g=new Game(),h=createHud({doc:view.doc,heroNames:{}});
 g.start();g.spawnBoss('big',3);g.spawnBoss('big',6);
 h.sync(g);h.placeMarkers(()=>({x:195,y:300}),390,844);
 const [a,b]=[h.els.bossMark,h.els.bossMark2];
 assert.deepEqual(view.writes.filter(w=>w[2]==='transform').map(w=>w[3]),['translate(177px,288px)','translate(213px,288px)']);
 assert.equal(a.hidden,false);assert.equal(b.hidden,false);
 assert.equal(h.els.bossHp.textContent,'640 / 640');
 assert.equal(h.els.bossHp2.textContent,'960 / 960');
 g.rescueEnemy(g.enemies.find(e=>e.boss));h.sync(g);
 assert.ok(a.hidden&&b.hidden);
});

test('same-kind replacement inherits the free letter even after a solo interval',async()=>{
 const {Game}=await import('../core.js');
 const view=page(),g=new Game(),h=createHud({doc:view.doc,heroNames:{}});
 g.start();g.spawnBoss('big',3);g.spawnBoss('big',6);h.sync(g);
 const [a,b]=g.enemies;
 g.rescueEnemy(a);h.sync(g);
 g.spawnBoss('big',9);h.sync(g);
 assert.equal(h.els.bossHp2.textContent,'960 / 960');
 b.x=260;
 const replacement=g.enemies.find(e=>e!==b);
 replacement.x=90;
 h.placeMarkers(x=>({x,y:300}),390,844);
 assert.deepEqual(view.writes.filter(w=>w[2]==='transform').map(w=>w[3]),['translate(90px,288px)','translate(260px,288px)']);
 assert.equal(h.els.bossName2.textContent,'乙 星冠守護者');
 assert.equal(h.els.bossHp.textContent,replacement.hp+' / '+replacement.maxHp);
});

test('wave warnings leave the hero visible between two displaced markers',async()=>{
 const {Game}=await import('../core.js');
 const view=page(),g=new Game(),h=createHud({doc:view.doc,heroNames:{}});
 g.start();g.spawnBoss('big',3);g.spawnBoss('mini',4);g.rush={};
 h.sync(g);
 h.placeMarkers((x,y)=>({x:195,y:y===1?230:10}),390,844);
 assert.deepEqual(view.writes.filter(w=>w[2]==='transform').map(w=>w[3]),['translate(153px,229px)','translate(237px,229px)']);
});

test('challenge notices yield to waves, replay once visually and follow only the enrolled IDs',async()=>{
 const {Game}=await import('../core.js');
 const p=page(),h=createHud({doc:p.doc,heroNames:{}});
 const g=new Game({coordinatedBosses:true,bossChallenge:true});
 g.start();g.time=529.99;g.nextBossMinute=9;g.pendingBoss={kind:'big',minute:6};
 h.sync(g);assert.equal(h.els.bossClockText.textContent,'大首領待命中');
 g.time=530;h.sync(g);assert.equal(h.els.bossClockText.textContent,'雙首領挑戰 10秒');
 assert.equal(h.els.noticeLive.textContent,'');
 g.time=540;g.scheduleBosses();
 const [a,b]=g.enemies;
 h.bossArrival(a);h.bossArrival(b);
 g.rush={};h.sync(g);assert.match(h.els.notice.textContent,/衝鋒/);
 g.rush=null;h.sync(g);assert.match(h.els.notice.textContent,/來襲/);
 for(let i=0;i<2;i++){
  g.airborne=[{}];h.sync(g);assert.match(h.els.notice.textContent,/傘兵/);
  g.airborne=[];h.sync(g);assert.equal(h.els.notice.textContent.includes('來襲'),i===0);
 }
 const spoken=()=>p.writes.filter(([id,key,text])=>id==='#noticeLive'&&key==='text'&&text.includes('雙首領'));
 assert.equal(spoken().length,1);
 g.rescueEnemy(a);g.spawnBoss('mini',10);h.sync(g);
 assert.doesNotMatch(h.els.bossName.textContent,/挑戰/);
 assert.match(h.els.bossName2.textContent,/挑戰/);
 g.rush={};g.rescueEnemy(b);h.sync(g);assert.match(h.els.notice.textContent,/衝鋒/);
 g.rush=null;h.sync(g);assert.match(h.els.notice.textContent,/挑戰完成/);
 h.tick(4);h.sync(g);assert.equal(h.noticeTimer,0);
 assert.equal(spoken().length,2);
});

test('a wave-delayed challenge start requires both original bosses even after replacement',async()=>{
 const {Game}=await import('../core.js');
 const p=page(),h=createHud({doc:p.doc,heroNames:{}});
 const g=new Game({coordinatedBosses:true,bossChallenge:true});
 g.start();g.time=540;g.nextBossMinute=9;g.scheduleBosses();
 const [a,b]=g.enemies;
 g.rush={};h.sync(g);
 g.rescueEnemy(a);g.rush=null;
 assert.equal(g.spawnBoss('big',10),true);h.sync(g);
 assert.doesNotMatch(h.els.notice.textContent,/雙首領挑戰/);
 assert.doesNotMatch(h.els.noticeLive.textContent,/雙首領挑戰/);
 g.rescueEnemy(b);h.sync(g);
 assert.match(h.els.notice.textContent,/挑戰完成/);
});

test('trio countdown, accessible third bar and concurrent completion announcements',async()=>{
 const {Game}=await import('../core.js');
 const p=page(),h=createHud({doc:p.doc,heroNames:{}});
 const g=new Game({trioChallenge:true,bossChallenge:true});
 g.start();g.time=540;g.nextBossMinute=9;g.scheduleBosses();
 g.time=890;g.nextBossMinute=15;g.pendingBoss={minute:14,kind:'mini'};
 h.sync(g);assert.equal(h.els.bossClockText.textContent,'三首領挑戰 10秒');
 g.time=900;g.scheduleBosses();g.rush={};h.sync(g);
 assert.match(h.els.notice.textContent,/衝鋒/);
 assert.equal(h.els.bossThird.hidden,false);
 assert.match(h.els.bossName3.textContent,/丙 挑戰·小首領/);
 assert.equal(h.els.bossTrack3.attrs['aria-valuenow'],String(g.enemies[2].hp));
 g.rush=null;h.sync(g);assert.match(h.els.noticeLive.textContent,/三首領挑戰/);
 h.placeMarkers(()=>({x:200,y:220}),390,844);
 assert.equal(h.els.bossMark3.hidden,false);
 for(const e of [...g.enemies])g.rescueEnemy(e);
 h.sync(g);assert.equal(h.els.noticeLive.textContent,'三首領挑戰完成！');
 assert.equal(h.els.bossMark3.hidden,true);
 h.tick(3);h.sync(g);assert.equal(h.els.noticeLive.textContent,'雙首領挑戰完成！');
});

test('trio survivors keep their badges, bar colours and projections through refills',async()=>{
 const {Game}=await import('../core.js');
 const p=page(),h=createHud({doc:p.doc,heroNames:{}}),g=new Game({trioChallenge:true});
 g.start();g.time=900;g.nextBossMinute=15;g.scheduleBosses();
 const [a,b,c]=g.enemies;
 const project=()=>h.placeMarkers(x=>({x,y:300}),390,844);
 const badges=()=>[h.els.bossMark,h.els.bossMark2,h.els.bossMark3].map(m=>!m.hidden);
 const bars=(letters)=>{
  for(const [i,letter] of [...letters].entries()){
   const suffix=['','2','3'][i],name=h.els['bossName'+suffix];
   assert.equal(name.textContent[0],letter);
   assert.equal(name.attrs['data-badge'],letter);
   assert.equal(h.els['bossFill'+suffix].attrs['data-badge'],letter);
  }
 };
 a.x=60;b.x=160;c.x=260;
 h.sync(g);project();bars('甲乙丙');
 g.rescueEnemy(a);g.enemies.reverse();b.x=170;c.x=270;
 h.sync(g);project();bars('乙丙');
 assert.deepEqual(badges(),[false,true,true]);
 assert.deepEqual(p.writes.filter(w=>w[2]==='transform').slice(-2),[
  ['#bossMark2','style','transform','translate(170px,288px)'],
  ['#bossMark3','style','transform','translate(270px,288px)']]);
 // Rescuing the first target does not dismiss the opening banner.
 h.placeMarkers((x,y)=>({x,y:y===1?400:100}),390,844);
 assert.deepEqual(p.writes.filter(w=>w[2]==='transform').slice(-2).map(w=>w[3]),
  ['translate(170px,237px)','translate(270px,237px)']);
 g.rescueEnemy(b);h.sync(g);project();
 assert.deepEqual(badges(),[false,false,false]);
 assert.doesNotMatch(h.els.bossName.textContent,/甲|乙|丙/);
 assert.equal(g.spawnBoss('mini',16),true);
 g.enemies.find(e=>e!==c).x=80;
 h.sync(g);project();bars('甲丙');
 assert.deepEqual(badges(),[true,false,true]);
});

test('rescuing the third boss alone immediately hides its marker',async()=>{
 const {Game}=await import('../core.js');
 const h=createHud({doc:page().doc,heroNames:{}}),g=new Game({trioChallenge:true});
 g.start();g.time=900;g.nextBossMinute=15;g.scheduleBosses();
 h.sync(g);h.placeMarkers(()=>({x:200,y:250}),390,844);
 assert.equal(h.els.bossMark3.hidden,false);
 g.rescueEnemy(g.enemies[2]);h.sync(g);
 assert.equal(h.els.bossMark3.hidden,true);
 assert.equal(h.els.bossMark2.hidden,false);
 assert.equal(h.els.bossMark.hidden,false);
});

async function pendingDualCompletion(){
 const {Game}=await import('../core.js');
 const p=page(),h=createHud({doc:p.doc,heroNames:{}}),g=new Game({trioChallenge:true,bossChallenge:true});
 g.start();g.time=540;g.nextBossMinute=9;g.scheduleBosses();h.sync(g);
 g.rush={active:true,exit:{...g.player},at:900,length:5};
 for(const e of [...g.enemies])g.rescueEnemy(e);
 h.sync(g);assert.match(h.els.notice.textContent,/衝鋒/);
 g.time=900;g.nextBossMinute=15;g.scheduleBosses();h.sync(g);
 g.rush=null;h.sync(g);assert.match(h.els.notice.textContent,/三首領挑戰/);
 return {p,h,g};
}

test('a blocked dual completion survives trio enrollment and is announced exactly once',async()=>{
 const {p,h,g}=await pendingDualCompletion();
 h.tick(3);h.sync(g);assert.equal(h.els.notice.textContent,'雙首領挑戰完成！');
 h.tick(3);h.sync(g);assert.equal(h.noticeTimer,0);
 for(const id of ['#notice','#noticeLive']){
  assert.equal(p.writes.filter(w=>w[0]===id&&w[1]==='text'&&w[2]==='雙首領挑戰完成！').length,1);
 }
});

test('restarting discards a dual completion queued behind the trio banner',async()=>{
 const {Game}=await import('../core.js');
 const {p,h}=await pendingDualCompletion();
 const g=new Game({trioChallenge:true,bossChallenge:true});
 p.writes.length=0;
 h.resetFeedback();h.sync(g);
 g.start();h.sync(g);
 h.tick(3);h.sync(g);
 for(const id of ['#notice','#noticeLive']){
  assert.equal(p.writes.some(([node,key,value])=>node===id&&key==='text'&&value==='雙首領挑戰完成！'),false,id);
 }
});
