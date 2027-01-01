import {LIMITS,bossKind,healthLabel} from './core.js';
import {WEAPONS} from './weapons.js';
import {HUD_OCCLUDERS,nextBossCountdown,bossClockLabel,formatClock,weaponIcon} from './ui.js';

// The in-game HUD (V10): permanent nodes looked up once, written only when a
// value changes (hudWrite keeps the last value per node and key), plus the short
// notice banner and the hurt/rescue feedback timers. It reads the game and never
// changes it. Split out of main.js without behaviour changes.
export const HUD_IDS=Object.freeze(["heroPortrait", "heroWebp", "bossPanel", "bossName", "bossHp", "bossFill", "bossTrack", "bossSecond", "bossName2", "bossHp2", "bossFill2", "bossTrack2", "bossMark", "bossMark2", "bossThird", "bossName3", "bossHp3", "bossFill3", "bossTrack3", "bossMark3", "hearts", "healthFill", "timer", "saved", "level", "xpFill", "xpLabel", "mainWeapon", "offhandWeapon", "mainWeaponName", "offhandWeaponName", "mainWeaponIcon", "offhandWeaponIcon", "game", "twoHandedBar", "twoHandedName", "twoHandedSlotLabel", "stowTwoHanded", "mainSlotLabel", "offhandSlotLabel", "magicFill", "magicLabel", "magicMeter", "stats", "vignette", "notice", "noticeLive", "bossClock", "bossClockText"]);

// doc: the page; heroNames: display names by hero id.
export function createHud({doc,heroNames}){
 const $=selector=>doc.querySelector(selector);
 // Permanent HUD nodes survive reset; modal controls are intentionally not cached.
 const hud=Object.fromEntries(HUD_IDS.map(id=>[id,$('#'+id)]));
 hud.loadout=$('.loadout');hud.rescues=$('.rescues');hud.root=$('#hud');
 // Opaque HUD panels that hide the world under them (see pointCovered in ui.js).
 const occluders=[...doc.querySelectorAll(HUD_OCCLUDERS)];
 // One store per kind of write, so a lookup needs no 'kind:key' string per call
 // and an unchanged value allocates nothing (no closure, no key).
 const stores={any:new WeakMap(),prop:new WeakMap(),attr:new WeakMap(),style:new WeakMap(),cls:new WeakMap()};
 function slot(store,el){let values=store.get(el);if(!values){values=new Map();store.set(el,values);}return values;}
 function same(values,key,value){return values.has(key)&&values.get(key)===value;}
 function hudWrite(el,key,value,apply){
  const values=slot(stores.any,el);if(same(values,key,value))return;
  apply();values.set(key,value);
 }
 function hudText(el,value){value=String(value);const values=slot(stores.any,el);if(same(values,'text',value))return;el.textContent=value;values.set('text',value);}
 function hudProp(el,key,value){const values=slot(stores.prop,el);if(same(values,key,value))return;el[key]=value;values.set(key,value);}
 function hudAttr(el,key,value){value=String(value);const values=slot(stores.attr,el);if(same(values,key,value))return;el.setAttribute(key,value);values.set(key,value);}
 function hudStyle(el,key,value){const values=slot(stores.style,el);if(same(values,key,value))return;el.style.setProperty(key,value);values.set(key,value);}
 function hudClass(el,key,value){value=Boolean(value);const values=slot(stores.cls,el);if(same(values,key,value))return;el.classList.toggle(key,value);values.set(key,value);}
 // Raw inputs of the last sync, per HUD section. A section formats its strings
 // only when one of its inputs changed; every string is a pure function of the
 // inputs compared, so the DOM receives exactly the writes it did before.
 const last={hero:undefined,hp:NaN,maxHp:NaN,
  pending:undefined,bossMinute:NaN,second:NaN,status:undefined,clock:NaN,saved:NaN,level:NaN,exp:NaN,nextExp:NaN,
  main:undefined,mainLevel:NaN,offhand:undefined,offhandLevel:NaN,twoHanded:undefined,stored:undefined,storedLevel:NaN,
  charge:NaN,goal:NaN,evolved:undefined,magicTwo:undefined};
 let noticeTimer=0,noticePriority=0,hurtTimer=0,bumpTimer=0;
 const arrivals=new Set();
 let announcing=null,challengeNotice=null,dualPending=false,dualRemaining;
 const rows=['','2','3'].map(key=>({mark:hud['bossMark'+key],name:hud['bossName'+key],hp:hud['bossHp'+key],fill:hud['bossFill'+key],track:hud['bossTrack'+key]}));
 // Markers stay hidden until the first projection of both world positions.
 for(const row of rows)hudProp(row.mark,'hidden',true);
 const topbar=$('#topbar');
 const owners=[null,null,null];
 let player,belowHud=0,warningHeight=0,lastProjection;
 if(typeof ResizeObserver!=='undefined'){
  const observer=new ResizeObserver(()=>{
   belowHud=Math.ceil(topbar.getBoundingClientRect().bottom+6);
   warningHeight=hud.notice.offsetHeight;
   hudStyle(hud.notice,'--below-hud',belowHud+'px');
   if(lastProjection)placeMarkers(lastProjection,doc.documentElement.clientWidth,doc.documentElement.clientHeight);
  });
  observer.observe(topbar);
  observer.observe(hud.notice);
 }
 function syncBoss(row,boss,code,target){
  const prefix=code<0?'':'甲乙丙'[code];
  row.code=code;
  const hp=Math.ceil(boss.hp),big=boss.boss==='big';
  if(row.enemy!==boss||row.prefix!==prefix||row.target!==target){
   hudAttr(row.name,'data-badge',prefix);
   hudAttr(row.fill,'data-badge',prefix);
   row.enemy=boss;row.prefix=prefix;row.target=target;
   const label=target?(prefix?prefix+' ':'')+'挑戰·'+(big?'大首領':'小首領'):prefix?prefix+(big?' 星冠守護者':' 補丁隊長'):(big?'大首領 · 星冠守護者':'小首領 · 補丁隊長');
   hudText(row.name,label);
   hudAttr(row.track,'aria-valuemax',boss.maxHp);
  }
  if(row.health!==boss.hp||row.max!==boss.maxHp){
   row.health=boss.hp;row.max=boss.maxHp;
   hudText(row.hp,hp+' / '+boss.maxHp);
   hudAttr(row.track,'aria-valuenow',hp);
   hudStyle(row.fill,'width',Math.max(0,boss.hp/boss.maxHp*100)+'%');
  }
 }
 // Reuse row order. Project after camera movement, without forcing a DOM layout.
 function placeMarkers(project,width,height){
  if(hud.bossSecond.hidden)return;
  lastProjection=project;
  // The opening banner can outlive the third bar after a quick rescue.
  const trioBanner=challengeNotice?.showing&&challengeNotice.source.ids.length===3;
  const top=noticePriority===4||trioBanner
   ?Math.max(height*(trioBanner ? .26 : .25),belowHud)+warningHeight+18:belowHud+18;
  const points=rows.slice(0,hud.bossThird.hidden?2:3).map(({enemy:e})=>{
   const crown=project(e.x,e.boss==='big'?3.9:2.8,e.z);
   if(!crown||crown.x<0||crown.x>width||crown.y>height)return null;
   return {x:Math.max(16,Math.min(width-16,crown.x)),y:Math.min(height-16,Math.max(top,crown.y-12))};
  });
  const [a,b]=points;
  if(a&&b&&Math.abs(a.y-b.y)<32&&Math.abs(a.x-b.x)<36){
   const middle=Math.max(34,Math.min(width-34,(a.x+b.x)/2));
   const shift=a.x<=b.x?18:-18;
   a.x=middle-shift;b.x=middle+shift;
  }
  // A tall warning can push both crowns down onto the hero. Leave a
  // clear centre between the two badges when they reach the hero's face.
  if(noticePriority===4||trioBanner){
   const hero=project(player.x,1,player.z);
   if(hero){
    const near=p=>p&&Math.abs(p.x-hero.x)<42&&Math.abs(p.y-hero.y)<42;
    if(near(a)||near(b)){
     const left=a&&b&&a.x>b.x?b:a,right=left===a?b:a;
     if(near(left))left.x=Math.max(16,hero.x-42);
     if(near(right))right.x=Math.min(width-16,hero.x+42);
    }
   }
  }
  // Move the third badge sideways only when a badge or the hero blocks it.
  const c=points[2];
  if(c){
   const hero=project(player.x,1,player.z);
   const clear=x=>[a,b].every(p=>!p||Math.abs(p.y-c.y)>=32||Math.abs(p.x-x)>=36)&&
    (!hero||Math.abs(hero.y-c.y)>=42||Math.abs(hero.x-x)>=42);
   for(let d=0;d<width;d+=18){
    if(c.x+d<=width-16&&clear(c.x+d)){c.x+=d;break;}
    if(c.x-d>=16&&clear(c.x-d)){c.x-=d;break;}
   }
  }
  for(let i=0;i<points.length;i++){
   const mark=rows[rows[i].code].mark,p=points[i];
   hudProp(mark,'hidden',!p);
   if(p)hudStyle(mark,'transform',`translate(${Math.round(p.x)}px,${Math.round(p.y)}px)`);
  }
 }
 function showNotice(text,tone,seconds,priority,speak=true){
  // A big-boss warning is not replaced by a smaller event while it is still showing.
  if(noticeTimer>0&&priority<noticePriority)return;
  if(priority===4&&announcing&&noticeTimer>0)arrivals.add(announcing);
  if(priority===4&&challengeNotice?.showing&&noticeTimer>0){
   challengeNotice.showing=false;
   if(!challengeNotice.complete&&!challengeNotice.replayed)challengeNotice.pending=true;
  }
  if(speak)hudText(hud.noticeLive,text);
  if(priority!==3)announcing=null;
  noticeTimer=seconds;noticePriority=priority;hudText(hud.notice,text);hudProp(hud.notice,'className','show '+tone);
 }
 function tick(dt){
  if(noticeTimer>0){noticeTimer=Math.max(0,noticeTimer-dt);if(noticeTimer===0){if(challengeNotice)challengeNotice.showing=false;hudText(hud.noticeLive,'');noticePriority=0;hudProp(hud.notice,'className','');}}
  hurtTimer=Math.max(0,hurtTimer-dt);bumpTimer=Math.max(0,bumpTimer-dt);
  hudClass(hud.vignette,'hurt',hurtTimer>0);hudClass(hud.rescues,'bump',bumpTimer>0);
 }
 function resetFeedback(){owners.fill(null);dualPending=false;dualRemaining=undefined;challengeNotice=null;hudText(hud.noticeLive,'');arrivals.clear();announcing=null;noticeTimer=noticePriority=hurtTimer=bumpTimer=0;hudText(hud.notice,'');hudProp(hud.notice,'className','');}
 function syncChallenge(challenge,first,second,third){
  const complete=!challenge.remaining.length;
  if(challengeNotice?.source!==challenge||challengeNotice.complete!==complete){
   challengeNotice={source:challenge,complete,pending:true,shown:false};
   // One start notice replaces all individual arrival notices for this pair.
   for(const e of arrivals)if(challenge.ids.includes(e.id))arrivals.delete(e);
   announcing=null;
  }
  const n=challengeNotice;
  if(!n.pending||noticePriority===4)return;
  if(!complete&&!challenge.ids.every(id=>id===first?.id||id===second?.id||id===third?.id))return;
  const title=challenge.ids.length===3?'三首領挑戰':'雙首領挑戰';
  const text=title+(complete?'完成！':challenge.added?' · 來襲！':'');
  showNotice(text,complete?'good challenge':'big challenge',2.8,3,!n.shown);
  n.replayed=n.shown;
  n.shown=n.showing=true;
  n.pending=false;
 }
 function syncStats({fps,game,calls,quality}){
  // Enemy count includes bosses; ground bombs (mines) have their own count.
  hudText(hud.stats,`${fps} FPS · ${game.enemies.length+(game.airborne?.length||0)} 敵 / ${game.rescued.length} 自由 / ${game.bullets.length} 光束 / ${game.bombs.length} 地雷 · ${calls} calls · ${quality}`);
 }
 function sync(game){
  const p=game.player;
  player=p;
  if(game.rush){
   const warning=game.enemies.some(e=>e.boss)?'衝鋒！避開首領，往側邊離開橘色區':'布偶要衝過來了！離開橘色區';
   showNotice(game.rush.active?'衝鋒中！避開橘色區':warning,'rush',Infinity,4);
  }else if(game.airborne?.length){
   showNotice(game.enemies.some(e=>e.boss)?'傘兵空降！避開首領和落點':'傘兵來了！空中攔截，落地快閃','rush',Infinity,4);
  }else if(game.paraUntil&&game.enemies.some(e=>e.para&&e.dash.phase!=='recover')){
   showNotice(game.enemies.some(e=>e.boss)?'傘兵衝刺！避開首領，離開橘色區':'傘兵衝刺！往側邊離開橘色區','rush',Infinity,4);
  }else if(noticePriority===4){
   noticeTimer=noticePriority=0;hudProp(hud.notice,'className','');hudText(hud.notice,'');hudText(hud.noticeLive,'');
  }
  if(game.heroId!==last.hero){last.hero=game.heroId;hudAttr(hud.heroWebp,'srcset','assets/'+game.heroId+'-portrait.webp');hudAttr(hud.heroPortrait,'src','assets/'+game.heroId+'-portrait.png');hudAttr(hud.heroPortrait,'alt',heroNames[game.heroId]+'救援隊員');}
  let first=null,second=null,third=null;
  for(const e of game.enemies)if(e.boss){
   if(second){third=e;break;}
   if(!first||(e.boss===first.boss?e.id<first.id:e.boss==='big')){
    second=first;first=e;
   }else second=e;
  }
  // Keep badges attached to entities, independent of the compact bar order.
  for(let i=0;i<owners.length;i++){
   const e=owners[i];
   if(e!==first&&e!==second&&e!==third)owners[i]=null;
  }
  if(second){
   for(const e of [first,second,third])if(e&&!owners.includes(e))owners[owners.indexOf(null)]=e;
  }
  hudProp(hud.bossPanel,'hidden',!first);
  hudProp(hud.bossSecond,'hidden',!second);
  hudClass(hud.bossPanel,'paired',!!second);
  hudProp(hud.bossThird,'hidden',!third);
  hudClass(hud.bossPanel,'trio',!!third);
  const targets=game.trio?.remaining??game.challenge?.remaining;
  let row=0;
  for(let code=0;code<owners.length;code++){
   const e=owners[code];
   if(second&&e)syncBoss(rows[row++],e,code,targets?.includes(e.id));
   else hudProp(rows[code].mark,'hidden',true);
  }
  if(first&&!second)syncBoss(rows[0],first,-1,targets?.includes(first.id));
  // Both sets of original IDs can finish together. Queue the older result
  // behind a priority warning or the trio announcement.
  // A completion may already be pending when the trio takes over the banner.
  const waiting=challengeNotice?.source===game.challenge&&challengeNotice?.complete&&challengeNotice.pending;
  if(game.trio&&(waiting||dualRemaining&&game.challenge?.remaining.length===0))dualPending=true;
  dualRemaining=game.challenge?.remaining.length;
  if(game.trio||game.challenge)syncChallenge(game.trio||game.challenge,first,second,third);
  if(dualPending&&noticePriority<3){
   showNotice('雙首領挑戰完成！','good challenge',2.8,3);
   dualPending=false;
  }
  // Track the actual entity so a replacement of the same kind cannot inherit a notice.
  for(const e of arrivals){
   if(e!==first&&e!==second&&e!==third){arrivals.delete(e);continue;}
   if(noticeTimer>0&&noticePriority>=3)continue;
   arrivals.delete(e);announcing=e;
   const big=e.boss==='big';
   showNotice(big?'大首領「星冠守護者」來襲！':'小首領「補丁隊長」出現了！',big?'big':'boss',2.8,3);
  }

  if(p.hp!==last.hp||p.maxHp!==last.maxHp){last.hp=p.hp;last.maxHp=p.maxHp;
   hudText(hud.hearts,healthLabel(p.hp,p.maxHp));hudStyle(hud.healthFill,'width',p.hp/p.maxHp*100+'%');
   hudAttr(hud.hearts,'role','img');hudAttr(hud.hearts,'aria-label','生命 '+Math.max(0,p.hp)+' / '+p.maxHp);}
  const critical=game.status==='running'&&p.hp>0&&p.hp<=1;hudClass(hud.vignette,'critical',critical);hudClass(hud.root,'critical',critical);
  hudClass(hud.game,'hero-polar',game.heroId==='polar');
  // The movement hint frees its footer row once the opening seconds have passed.
  hudClass(hud.game,'hint-done',game.time>12);
  // The countdown shows whole seconds, the same ceil nextBossCountdown takes.
  const bossSecond=Math.ceil(game.nextBossMinute*60-game.time);
  if(game.pendingBoss!==last.pending||game.nextBossMinute!==last.bossMinute||bossSecond!==last.second||game.status!==last.status){
   last.pending=game.pendingBoss;last.bossMinute=game.nextBossMinute;last.second=bossSecond;last.status=game.status;
   const nextBoss=nextBossCountdown(game,bossKind,LIMITS.duration);hudText(hud.bossClockText,bossClockLabel(nextBoss));
   hudClass(hud.bossClock,'big',(nextBoss.kind==='big'||nextBoss.kind==='challenge'||nextBoss.kind==='trio')&&nextBoss.state!=='none');hudClass(hud.bossClock,'calm',nextBoss.state==='none');
   hudClass(hud.bossClock,'imminent',nextBoss.state==='soon'&&nextBoss.seconds<=10&&game.status==='running');}
  const clock=Math.max(0,Math.floor(game.time));if(clock!==last.clock){last.clock=clock;hudText(hud.timer,formatClock(game.time));}
  if(game.saved!==last.saved){last.saved=game.saved;hudText(hud.saved,game.saved);}
  if(game.level!==last.level){last.level=game.level;hudText(hud.level,'Lv. '+game.level);}
  if(game.exp!==last.exp||game.nextExp!==last.nextExp){last.exp=game.exp;last.nextExp=game.nextExp;hudStyle(hud.xpFill,'width',game.exp/game.nextExp*100+'%');hudText(hud.xpLabel,game.exp+' / '+game.nextExp);
   hudAttr(hud.xpLabel,'aria-valuemax',game.nextExp);hudAttr(hud.xpLabel,'aria-valuenow',Math.min(game.exp,game.nextExp));}
  syncSlot('main','mainLevel',game);syncSlot('offhand','offhandLevel',game);
  const twoHanded=WEAPONS[game.twoHanded],storedTwoHanded=WEAPONS[game.twoHandedWeapon],storedLevel=storedTwoHanded?game.weaponLevel(storedTwoHanded.id):0;
  if(game.twoHanded!==last.twoHanded||game.twoHandedWeapon!==last.stored||storedLevel!==last.storedLevel){
   last.stored=game.twoHandedWeapon;last.storedLevel=storedLevel;
   hudClass(hud.game,'has-twohand',Boolean(storedTwoHanded));
   hudProp(hud.twoHandedBar,'hidden',!storedTwoHanded);
   hudClass(hud.twoHandedBar,'active',Boolean(twoHanded));
   if(storedTwoHanded)hudText(hud.twoHandedName,storedTwoHanded.name+' Lv.'+storedLevel);
   hudText(hud.twoHandedSlotLabel,twoHanded?'雙手 · 使用中':'雙手 · 背負');
   hudText(hud.stowTwoHanded,twoHanded?'收起雙手砲':'使用雙手砲');
   hudText(hud.mainSlotLabel,twoHanded?'主手 · 背負':'主手');
   hudText(hud.offhandSlotLabel,twoHanded?'副手 · 暫停':'副手');
   hudClass(hud.loadout,'stowed',Boolean(twoHanded));}
  const magic=game.magic,charge=Math.min(magic.goal,Math.max(0,magic.charge));
  if(charge!==last.charge||magic.goal!==last.goal||magic.evolved!==last.evolved||game.twoHanded!==last.twoHanded){
   last.charge=charge;last.goal=magic.goal;last.evolved=magic.evolved;
   hudStyle(hud.magicFill,'width',(magic.evolved?100:charge/magic.goal*100)+'%');hudStyle(hud.offhandWeapon,'--charge',String(magic.evolved?100:Math.round(charge/magic.goal*100)));
   hudText(hud.magicLabel,(magic.evolved?'法器已進化':'魔力 '+charge+' / '+magic.goal)+(twoHanded?' · 暫停':''));
   hudClass(hud.magicMeter,'evolved',magic.evolved);
   hudAttr(hud.magicMeter,'aria-label',(magic.evolved?'副手法器已進化，本局保留此法器的進化':'副手魔力 '+charge+' / '+magic.goal+'，救援朋友可充能')+(twoHanded?'。使用雙手砲時暫停，收起後恢復。':''));
   hudAttr(hud.magicMeter,'aria-valuenow',magic.evolved?magic.goal:charge);hudAttr(hud.magicMeter,'aria-valuemax',magic.goal);
   hudClass(hud.offhandWeapon,'evolved',magic.evolved);}
  last.twoHanded=game.twoHanded;
  hudProp(hud.stowTwoHanded,'disabled',game.status!=='running');
 }
 // One weapon card: name, level, icon, colour and tooltip change only with the weapon or its level.
 function syncSlot(slot,levelKey,game){
  const id=game.loadout[slot],level=game.weaponLevel(id);
  if(id===last[slot]&&level===last[levelKey])return;
  last[slot]=id;last[levelKey]=level;
  const weapon=WEAPONS[id],card=hud[slot+'Weapon'];
  hudText(hud[slot+'WeaponName'],weapon.name+' Lv.'+level);const icon=hud[slot+'WeaponIcon'];hudWrite(icon,'icon',weapon.id,()=>{icon.innerHTML=weaponIcon(weapon.id);});
  hudStyle(card,'--weapon-color',weapon.color);hudProp(card,'title',weapon.description);
 }
 return {els:hud,occluders,write:hudWrite,text:hudText,prop:hudProp,attr:hudAttr,style:hudStyle,cls:hudClass,sync,syncStats,showNotice,tick,resetFeedback,placeMarkers,bossArrival(e){arrivals.add(e);},
  hurt(){hurtTimer=.5;},bump(){bumpTimer=.32;},
  // A dialog opening ends the hurt flash at once.
  clearHurt(){hurtTimer=0;hudClass(hud.vignette,'hurt',false);},
  // The current notice no longer blocks a lower-priority one (test interface).
  expireNotice(){noticeTimer=0;},
  get noticeTimer(){return noticeTimer;}};
}
