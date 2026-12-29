import {LIMITS,bossKind,healthLabel} from './core.js';
import {WEAPONS} from './weapons.js';
import {HUD_OCCLUDERS,nextBossCountdown,bossClockLabel,formatClock,weaponIcon} from './ui.js';

// The in-game HUD (V10): permanent nodes looked up once, written only when a
// value changes (hudWrite keeps the last value per node and key), plus the short
// notice banner and the hurt/rescue feedback timers. It reads the game and never
// changes it. Split out of main.js without behaviour changes.
export const HUD_IDS=Object.freeze(["heroPortrait", "bossPanel", "bossName", "bossHp", "bossFill", "hearts", "healthFill", "timer", "saved", "level", "xpFill", "xpLabel", "mainWeapon", "offhandWeapon", "mainWeaponName", "offhandWeaponName", "mainWeaponIcon", "offhandWeaponIcon", "game", "twoHandedBar", "twoHandedName", "twoHandedSlotLabel", "stowTwoHanded", "mainSlotLabel", "offhandSlotLabel", "magicFill", "magicLabel", "magicMeter", "stats", "vignette", "notice", "bossClock", "bossClockText"]);

// doc: the page; heroNames: display names by hero id.
// Use the same projection as taps, including the rotated camera and portrait framing.
export function rushNotice(player,rush,project){
 const origin=project(player.x,0,player.z);
 const direction=point=>{
  const q=project(point.x,0,point.z);
  const octant=Math.round(Math.atan2(q.y-origin.y,q.x-origin.x)*4/Math.PI);
  return ['右 →','右下 ↘','下 ↓','左下 ↙','左 ←','左上 ↖','上 ↑','右上 ↗'][(octant+8)%8];
 };
 return '衝鋒群從'+direction(rush.spots[2])+' 來！往'+direction(rush.exit)+' 躲';
}

export function createHud({doc,heroNames,projectToScreen}){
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
 const last={hero:undefined,bossKind:undefined,bossHp:NaN,bossMax:NaN,bossWidth:NaN,hp:NaN,maxHp:NaN,
  pending:undefined,bossMinute:NaN,second:NaN,status:undefined,clock:NaN,saved:NaN,level:NaN,exp:NaN,nextExp:NaN,
  main:undefined,mainLevel:NaN,offhand:undefined,offhandLevel:NaN,twoHanded:undefined,stored:undefined,storedLevel:NaN,
  charge:NaN,goal:NaN,evolved:undefined,magicTwo:undefined};
 let noticeTimer=0,noticePriority=0,hurtTimer=0,bumpTimer=0;
 function showNotice(text,tone,seconds,priority){
  // A big-boss warning is not replaced by a smaller event while it is still showing.
  if(noticeTimer>0&&priority<noticePriority)return;
  noticeTimer=seconds;noticePriority=priority;hudText(hud.notice,text);hudProp(hud.notice,'className','show '+tone);
 }
 function tick(dt){
  if(noticeTimer>0){noticeTimer=Math.max(0,noticeTimer-dt);if(noticeTimer===0){noticePriority=0;hudProp(hud.notice,'className','');}}
  hurtTimer=Math.max(0,hurtTimer-dt);bumpTimer=Math.max(0,bumpTimer-dt);
  hudClass(hud.vignette,'hurt',hurtTimer>0);hudClass(hud.rescues,'bump',bumpTimer>0);
 }
 function resetFeedback(){noticeTimer=noticePriority=hurtTimer=bumpTimer=0;hudText(hud.notice,'');hudProp(hud.notice,'className','');}
 function syncStats({fps,game,calls,quality}){
  // Enemy count includes bosses; ground bombs (mines) have their own count.
  hudText(hud.stats,`${fps} FPS · ${game.enemies.length+(game.airborne?.length||0)} 敵 / ${game.rescued.length} 自由 / ${game.bullets.length} 光束 / ${game.bombs.length} 地雷 · ${calls} calls · ${quality}`);
 }
 function sync(game){
  const p=game.player;
  if(game.rush){
   showNotice(rushNotice(p,game.rush,projectToScreen),'rush',Infinity,4);
  }else if(game.airborne?.length){
   showNotice('傘兵空降！落地後會衝鋒','rush',Infinity,4);
  }else if(noticePriority===4){
   noticeTimer=noticePriority=0;hudProp(hud.notice,'className','');hudText(hud.notice,'');
  }
  if(game.heroId!==last.hero){last.hero=game.heroId;hudAttr(hud.heroPortrait,'src','assets/'+game.heroId+'-portrait.png');hudAttr(hud.heroPortrait,'alt',heroNames[game.heroId]+'救援隊員');}
  let active=null;for(const e of game.enemies)if(e.boss&&(!active||e.boss==='big'&&active.boss!=='big'))active=e;
  hudProp(hud.bossPanel,'hidden',!active);if(active){const boss=active,hp=Math.ceil(boss.hp),width=Math.max(0,boss.hp/boss.maxHp*100);
   if(boss.boss!==last.bossKind){last.bossKind=boss.boss;hudText(hud.bossName,(boss.boss==='big'?'大首領 · 星冠守護者':'小首領 · 補丁隊長'));}
   if(hp!==last.bossHp||boss.maxHp!==last.bossMax){last.bossHp=hp;last.bossMax=boss.maxHp;hudText(hud.bossHp,hp+' / '+boss.maxHp);}
   if(width!==last.bossWidth){last.bossWidth=width;hudStyle(hud.bossFill,'width',width+'%');}}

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
   hudClass(hud.bossClock,'big',nextBoss.kind==='big'&&nextBoss.state!=='none');hudClass(hud.bossClock,'calm',nextBoss.state==='none');
   hudClass(hud.bossClock,'imminent',nextBoss.state==='soon'&&nextBoss.seconds<=10&&game.status==='running');}
  const clock=Math.max(0,Math.floor(game.time));if(clock!==last.clock){last.clock=clock;hudText(hud.timer,formatClock(game.time));}
  if(game.saved!==last.saved){last.saved=game.saved;hudText(hud.saved,game.saved);}
  if(game.level!==last.level){last.level=game.level;hudText(hud.level,'Lv. '+game.level);}
  if(game.exp!==last.exp||game.nextExp!==last.nextExp){last.exp=game.exp;last.nextExp=game.nextExp;hudStyle(hud.xpFill,'width',game.exp/game.nextExp*100+'%');hudText(hud.xpLabel,game.exp+' / '+game.nextExp);}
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
   hudAttr(hud.stowTwoHanded,'aria-pressed',twoHanded?'true':'false');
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
 return {els:hud,occluders,write:hudWrite,text:hudText,prop:hudProp,attr:hudAttr,style:hudStyle,cls:hudClass,sync,syncStats,showNotice,tick,resetFeedback,
  hurt(){hurtTimer=.5;},bump(){bumpTimer=.32;},
  // A dialog opening ends the hurt flash at once.
  clearHurt(){hurtTimer=0;hudClass(hud.vignette,'hurt',false);},
  // The current notice no longer blocks a lower-priority one (test interface).
  expireNotice(){noticeTimer=0;},
  get noticeTimer(){return noticeTimer;}};
}
