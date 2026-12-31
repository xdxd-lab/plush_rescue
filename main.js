import {scheduleDetails} from './loading.js';
import {gardenParts,stageGardenParts} from './garden-props.js';
import * as THREE from './vendor/three.module.js';
import {Game,Stick,UPGRADES,LIMITS,ALLY} from './core.js';
import {MAPS,buildMap} from './maps.js';
import {makePlush} from './characters.js';
import {CAMERA,cameraOffset,createGameCamera,fitGameCamera,screenToWorldInput,screenToWorldAt} from './camera.js';
import {createEffects} from './effects.js';
import {createCrowd} from './crowd.js';
import {createTouchVisuals} from './touch-visuals.js';
import {applyMapLighting,positionCameraFill} from './lighting.js';
import {WEAPONS} from './weapons.js';
import {createBossVisuals} from './boss-visuals.js';
import {createEnemyVisuals,createRushOffscreen} from './enemy-visuals.js';
import {createWeaponVisuals} from './weapon-visuals.js';
import {createAllyVisuals,ALLY_VISUAL} from './ally-visuals.js';
import {createShotVisuals} from './shot-visuals.js';
import {createSettingsStore} from './settings-store.js';
import {createChoiceTimer} from './choice-timer.js';
import {createAudio} from './audio.js';
import {createHud} from './hud.js';
import {createDialogs} from './dialogs.js';
import {createPickup} from './pickup.js';
import {createInput} from './input-controller.js';
import {createPausedRenderGate,createPausedViewKey,bindPausedRenderInvalidation} from './paused-render.js';
import {createRenderSync} from './render-sync.js';
import {createWarmupGame,warmupCoverage,finishWarmup,shouldWarmup} from './shader-warmup.js';
import {showWebGLStartError} from './webgl-recovery.js';
import {createTapTracker,createHoverTracker,dropHitShape,pickDropAt,readSettings,readRecords} from './ui.js';
const $=s=>document.querySelector(s),canvas=$('#world'),overlay=$('#overlay'),dialog=$('#dialog');
let renderer;try{renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});}catch(e){showWebGLStartError({dialog,overlay,location});throw e;}
// three.js reads every shader's compile log synchronously while this is on, which stalls
// the first frame of each new material; production skips it, ?debug=1 keeps it.
renderer.debug.checkShaderErrors=new URLSearchParams(location.search).get('debug')==='1';
renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
const scene=new THREE.Scene();scene.background=new THREE.Color('#bdc2b1');scene.fog=new THREE.Fog('#bdc2b1',46,88);
const camera=createGameCamera(innerWidth,innerHeight,{orthographic:new URLSearchParams(location.search).get('camera')==='ortho'});const hemi=new THREE.HemisphereLight('#fff0d9','#637579',1.65);scene.add(hemi);
const sun=new THREE.DirectionalLight('#ffe6bf',3.0);sun.position.set(-14,26,8);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-24,right:24,top:24,bottom:-24,near:1,far:65});sun.shadow.normalBias=.018;sun.shadow.radius=2;sun.shadow.bias=-.0002;scene.add(sun);scene.add(sun.target);
const rim=new THREE.DirectionalLight('#d0e8f0',.85);rim.position.set(8,9,-15);scene.add(rim);
const fill=new THREE.DirectionalLight('#c7daf1',0);fill.name='Low camera-side moon bounce';fill.visible=false;fill.castShadow=false;scene.add(fill,fill.target);
// Remembered settings (settings-store.js); prefs holds the values used this session.
const settings=createSettingsStore({getStorage:()=>{try{return localStorage;}catch{return null;}}}),prefs=settings.prefs;
const heroNames={pudding:'布丁狗',polar:'北極熊'};
let game,map,hero,lastStatus='',frameTime=0,frames=0,fps=0,renderDirty=true;
const pausedRender=createPausedRenderGate(),pausedViewKey=createPausedViewKey();
bindPausedRenderInvalidation({gate:pausedRender,win:window,doc:document,canvas,overlay,dialog});
let renderDpr=devicePixelRatio;
// Auto-equip is stored on its own key; a failed write still applies for this session.
function setAutoEquip(value){game.autoEquip=settings.setAutoEquip(value);}
// V12 presentation state. It observes game events and state; it never changes gameplay.
const storage=settings.storage;
const motionQuery=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const reduceMotion=()=>Boolean(motionQuery?.matches);
// Short taps on drops (V12.1): each pointer is judged at release; the loop resolves them.
const taps=createTapTracker(),pendingTaps=[],tapClock=()=>performance.now();
// V12.2.1 mouse hover pickup: the last mouse position (null until the mouse moves over the game) and whether it moved since the last frame.
const hover=createHoverTracker(),pickupState={hoverPoint:null,hoverMoved:false,hoverLabel:null};
function clearHover(){pickupController.clearHover();}
// Auto-choice countdown for level-up and pickup dialogs (choice-timer.js).
const choiceTimer=createChoiceTimer({doc:document,win:window,dialog,enabled:()=>prefs.autoChoose,getGame:()=>game,getKey:()=>lastStatus,onAutoChosen:label=>showNotice('已自動選擇：'+label,'good',2,1)});
const runTrack={bosses:0,evolved:new Set(),aliveBosses:new Map(),nextAlive:new Map()};
// Boss allies share the crowd's plush batches; reserve room for them.
const crowd=createCrowd(THREE,scene,{...LIMITS,rescued:LIMITS.rescued+ALLY_VISUAL.reserve});
const allyVisuals=createAllyVisuals(THREE,scene),shotVisuals=createShotVisuals(THREE,scene,{onAtlasReady:()=>{renderDirty=true;}});
const weaponVisuals=createWeaponVisuals(THREE,scene);
// since v12.11.0: a lost context (GPU reset, driver update, too many tabs) pauses the run
// instead of letting it continue behind a frozen picture; three.js restores the context.
canvas.addEventListener('webglcontextlost',()=>{if(game?.status==='running')pause();});
canvas.addEventListener('webglcontextrestored',()=>{shotVisuals.reloadAtlas();bossVisuals.warm(renderer,camera);renderDirty=true;});
const bossVisuals=createBossVisuals(THREE,scene,renderer.getContext?.().getContextAttributes()?.antialias),enemyVisuals=createEnemyVisuals(THREE,scene);
const ordinaryEnemies=[];
const stick=new Stick(),keys=new Set(),enemies=new Map(),rescued=new Map(),bullets=new Map(),enemyPool=[[],[],[],[]],freePool=[[],[],[],[]],bulletPool=[];
// V12.4: mtk-viewer style dots and press rings for fingers and pens (never the mouse).
const touchFx=createTouchVisuals($('#touchFx'),{doc:document});touchFx.setEnabled(prefs.touchFx);
const bulletGeometry=new THREE.SphereGeometry(1,12,8),bulletMaterial=new THREE.MeshBasicMaterial({color:'#d8fcff'}),bulletGlowMaterial=new THREE.MeshBasicMaterial({color:'#63e3ff',transparent:true,opacity:.28,depthWrite:false,blending:THREE.AdditiveBlending});
const fx=createEffects(THREE,scene,LIMITS),cameraDelta=cameraOffset(),cameraTarget=new THREE.Vector3();
const names=['鈕扣街坊庭院','荒廢溫室花園','月光遊樂場'];const params=new URLSearchParams(location.search);let debugMap=params.get('map');const mapIndex=()=>{if(debugMap===null)return null;const n=Number(debugMap);if(Number.isInteger(n)&&n>=0&&n<=2)return n;const i=MAPS.findIndex(x=>x.id===debugMap);return i>=0?i:null;};
// Sound effects and background music (audio.js, music.js); unlocked from the first gesture that starts or resumes play.
const sfx=createAudio({getContextClass:()=>window.AudioContext||window.webkitAudioContext,volume:()=>prefs.volume,muted:()=>prefs.muted,musicVolume:()=>prefs.musicVolume});
// since v12.12.0: the boss track plays while any boss is on the field; a run in a menu
// (pause, level-up, pickup) keeps its track at a lower level; the title and results are silent.
const MUSIC_STATUSES=new Set(['running','paused','pickup','upgrade']);
function musicSong(game){
 if(!MUSIC_STATUSES.has(game.status))return null;
 for(const enemy of game.enemies)if(enemy.boss)return 'boss';
 return 'main';
}
// since v12.11.0: any later gesture may revive a context the OS suspended or
// interrupted mid-run (iOS calls, lock screen); a hidden page releases the device.
for(const type of ['pointerdown','keydown'])addEventListener(type,()=>sfx.wake(),{capture:true,passive:true});
// since v12.13.0: coming back (tab shown, page restored from bfcache) wakes the device
// right away, so paused-menu music returns without waiting for the next tap.
document.addEventListener('visibilitychange',()=>{if(document.hidden)sfx.sleep();else sfx.wake();});
addEventListener('pagehide',()=>sfx.sleep());
addEventListener('pageshow',()=>sfx.wake());
function clearWorld(){renderSync.clearWorld();}
let scenery=null,garden=null;
const details=[];
const compilePart=mesh=>renderer.compileAsync?.(mesh,camera,scene)??renderer.compile(mesh,camera,scene);
function stageGarden(){
 garden?.cancel();
 garden=scenery?stageGardenParts(gardenParts(map.group,scenery),compilePart):null;
}
function installDetail(module){
 if(module.gardenPropData){scenery=module.gardenPropData;stageGarden();}
 else details.push(weaponVisuals.prepareDetails(module));
}
// Compile only the new part with the live lights. Never swap out the live
// game or clear pools to repeat the initial shader warm-up during play.
function advanceDetails(now){
 if(details.length){
  const item=details[0].next();
  if(item.done)details.shift();
  else{renderer.compile(item.value,camera,scene);renderDirty=true;}
  return;
 }
 if(!garden)return;
 const state=garden.advance(now);
 if(state!=='idle')renderDirty=true;
 if(state==='done')garden=null;
}
function reset(){choiceTimer.clear();renderDirty=true;clearWorld();clearInput();if(map)map.dispose();if(hero)scene.remove(hero);game=new Game({map:mapIndex(),dasherRush:true,paratroopers:true,coordinatedBosses:true,autoEquip:prefs.autoEquip,heroId:prefs.hero});game.rushOffscreen=createRushOffscreen(THREE,camera);map=buildMap(THREE,scene,game.map);stageGarden();game.obstacles=map.obstacles;game.bounds=map.bounds;Object.assign(game.player,map.spawn);hero=makePlush(THREE,{hero:true,heroId:game.heroId});hero.scale.setScalar(1.1);game.muzzleOffset=hero.userData.getMuzzleOffset();game.player.angle=Math.PI/3;scene.add(hero);$('#mapName').textContent=names[game.map];hud.game.dataset.map=MAPS[game.map]?.id||'courtyard';
 const hadFill=fill.visible;
 applyMapLighting(map.lighting,{scene,renderer,hemi,sun,rim,fill});
 lastStatus='';resetPresentation();hudView.sync(game);
 if(shouldWarmup(shaderWarmup,renderer.shadowMap.enabled))warmShaders();
 else if(hadFill!==fill.visible)bossVisuals.warm(renderer,camera);
}
function resetPresentation(){
 hudView.resetFeedback();
 runTrack.bosses=0;runTrack.evolved.clear();runTrack.aliveBosses.clear();runTrack.nextAlive.clear();
}
// Bosses leave game.enemies only through rescue (or a reset, which clears this record).
function trackRun(){
 const magic=game.magic;
 if(magic.evolved&&!runTrack.evolved.has(magic)){runTrack.evolved.add(magic);showNotice(WEAPONS[game.loadout.offhand].name+' 進化了！','magic',2.6,2);}
 const next=runTrack.nextAlive;next.clear();
 for(const e of game.enemies)if(e.boss){
  next.set(e.id,e.boss);
  if(!runTrack.aliveBosses.has(e.id)&&game.events.some(event=>event.kind==='boss'&&event.boss===e.boss))hudView.bossArrival(e);
 }
 for(const [id,kind] of runTrack.aliveBosses)if(!next.has(id)){runTrack.bosses++;showNotice(game.bossAllies?(kind==='big'?'大首領':'首領')+`變成小夥伴，陪你戰鬥 ${ALLY.duration} 秒！`:(kind==='big'?'大首領被溫柔救回了！':'首領被溫柔救回了！'),'good',2.4,2);}
 runTrack.nextAlive=runTrack.aliveBosses;runTrack.aliveBosses=next;
}
function resize(){renderDirty=true;pausedRender.invalidate();let w=innerWidth,h=innerHeight;// Ratio first: setPixelRatio re-runs setSize with the old size, so this order resizes the drawing buffer once.
 renderer.setPixelRatio(Math.min(devicePixelRatio,prefs.quality==='high'?2:prefs.quality==='balanced'?1.6:1));renderer.setSize(w,h,false);fitGameCamera(camera,w,h);}
// Sun shadow map per quality: high keeps 2048, balanced 1024, low has no shadows.
// three.js only builds the map when it is missing, so a size change or low
// quality frees the old one (and its depth texture) here; the next shadow render
// rebuilds it at the new size.
const SHADOW_MAP_SIZE=Object.freeze({high:2048,balanced:1024,low:0});
function setShadowQuality(v){
 const size=SHADOW_MAP_SIZE[v]??SHADOW_MAP_SIZE.balanced,map=sun.shadow.map;
 if(map&&map.width!==size){map.depthTexture?.dispose();map.depthTexture=null;map.dispose();sun.shadow.map=null;}
 if(size)sun.shadow.mapSize.set(size,size);
}
function setQuality(v){
 const shadows=renderer.shadowMap.enabled;
 prefs.quality=v;setShadowQuality(v);renderer.shadowMap.enabled=v!=='low';renderer.shadowMap.needsUpdate=true;resize();
 if(game&&shadows!==renderer.shadowMap.enabled)bossVisuals.warm(renderer,camera);
}
function clearInput(){inputController.clearInput();}
function pause(){game.pause();clearInput();syncOverlay();}
// The HUD (hud.js): permanent nodes, change-only writes, notices and hit/rescue feedback.
const hudView=createHud({doc:document,heroNames}),hud=hudView.els,hudOccluders=hudView.occluders;
const showNotice=hudView.showNotice;
const inputController=createInput({document,window,canvas,overlay,dialog,stick,keys,taps,pendingTaps,touchFx,hover,pickupState,clearHover,getGame:()=>game,tapClock,reduceMotion,hudOccluders,pause,resume,syncOverlay,resize,setStatsVisible,prefs,hudView,setRenderDirty:()=>{renderDirty=true;},getCamera:()=>camera,getSize:()=>({width:innerWidth,height:innerHeight}),getStyle:el=>getComputedStyle(el)});
function input(){return inputController.input();}
function syncStats(){hudView.syncStats({fps,game,calls:renderer.info.render.calls,quality:prefs.quality});}
function setStatsVisible(value,persist=true){prefs.stats=Boolean(value);hud.stats.hidden=!prefs.stats;if(prefs.stats)syncStats();if(persist)settings.save();}
function startGame(){shaderWarmup.startedBeforeReady=!shaderWarmup.ready;game.start();}
function restart(){sfx.unlock();debugMap=null;reset();startGame();syncOverlay();}
function resume(){clearInput();sfx.unlock();game.resume();syncOverlay();}
const dialogs=createDialogs({document,overlay,dialog,canvas,getGame:()=>game,getLastStatus:()=>lastStatus,setLastStatus:value=>{lastStatus=value;},setRenderDirty:()=>{renderDirty=true;},prefs,settings,choiceTimer,clearInput,hudView,runTrack,storage,heroNames,names,setQuality,sfx,setAutoEquip,touchFx,setStatsVisible,restart,resume});
function syncOverlay(){dialogs.syncOverlay();}
function renderBestLine(){dialogs.renderBestLine();}
function updateCamera(){renderSync.updateCamera();}
// Shader warm-up (shader-warmup.js). A staged game with one of everything is put
// in the scene for a single compile call, then the real game is restored, so the
// first boss, ally, telegraph, mine or effect does not stall a frame. It runs at a
// reset whose game is still waiting to start, once per shadow setting (quality
// low turns shadows off, which needs other programs). Nothing is rendered.
const shaderWarmup={runs:0,shadows:null,programsBefore:0,programsAfter:0,ready:false,error:null,coverage:null,stageMs:0,readyMs:0,startedBeforeReady:false};
function stageEffects(events){
 for(const event of events){
  if(event.kind==='rescue')fx.burst(event.x,event.z);
  else if(event.kind==='allyShot')allyVisuals.shot(event);
  else if(event.kind==='hit')shotVisuals.hit(event,{reduceMotion:false,quality:'balanced'});
 }
 fx.update(0,camera);weaponVisuals.update(0,events,game,camera,innerHeight);allyVisuals.update(0);shotVisuals.update(0,camera);
}
function warmShaders(){
 if(typeof renderer.compile!=='function')return;
 const real=game,warmup=shaderWarmup,t0=performance.now();
 warmup.runs++;warmup.shadows=renderer.shadowMap.enabled;warmup.ready=false;warmup.error=null;warmup.startedBeforeReady=false;warmup.programsBefore=renderer.info.programs?.length??0;
 try{
  game=createWarmupGame({map:real.map,heroId:real.heroId,muzzleOffset:real.muzzleOffset});
  warmup.coverage=warmupCoverage(game);
  syncModels();stageEffects(game.events);
  // compileAsync collects the materials now and only waits for the driver afterwards.
  const done=typeof renderer.compileAsync==='function'?renderer.compileAsync(scene,camera):renderer.compile(scene,camera);
  const programs=[...(renderer.info.programs??[])];
  warmup.programsAfter=programs.length;warmup.stageMs=performance.now()-t0;
  finishWarmup(done,{warmup,renderer,programs,run:warmup.runs,shadows:warmup.shadows,t0});
 }catch(error){warmup.error=String(error?.message||error);}
 finally{game=real;clearWorld();syncModels();renderDirty=true;}
}
function syncModels(){renderSync.syncModels();}
const pickupController=createPickup({document,canvas,camera,getGame:()=>game,getSize:()=>({width:innerWidth,height:innerHeight}),weaponVisuals,hudOccluders,pendingTaps,hover,pickupState,overlay,setRenderDirty:()=>{renderDirty=true;},getDropShapes:(...args)=>dropShapes(...args)});
function projectToScreen(...args){return pickupController.projectToScreen(...args);}
function projectBoss(x,y,z){return projectToScreen(x,y,z,{left:0,top:0,width:innerWidth,height:innerHeight});}
function viewRect(){return pickupController.viewRect();}
function dropShapes(...args){return pickupController.dropShapes(...args);}
const tapAxes=pickupController.tapAxes;
function resolveTaps(){pickupController.resolveTaps();}
function resolveHover(realDt){pickupController.resolveHover(realDt);}
function effects(dt){
 sfx.playEvents(game.events);
 for(const event of game.events){
  // Sound selection never removes or reorders visual events.
  if(event.kind==='rescue'){fx.burst(event.x,event.z);hudView.bump();}
  else if(event.kind==='hurt')hudView.hurt();
  else if(event.kind==='boss'){
   // Only new, surviving arrivals. The scheduler spawns at most one per step.
   for(const e of game.enemies)if(e.boss===event.boss&&!runTrack.nextAlive.has(e.id))hudView.bossArrival(e);
  }
  else if(event.kind==='allyShot')allyVisuals.shot(event);
  else if(event.kind==='hit')shotVisuals.hit(event,{reduceMotion:reduceMotion(),quality:prefs.quality});
  else if(event.kind==='allyLeave')fx.burst(event.x,event.z);
  else if(event.kind==='skill'){const u=UPGRADES.find(x=>x.id===event.upgradeId);if(u)showNotice('獲得技能 · '+u.name+'：'+u.description,'good',2.4,1);}
 }
 fx.update(dt,camera);weaponVisuals.update(dt,game.events,game,camera,innerHeight);allyVisuals.update(dt);shotVisuals.update(dt,camera);
}
const renderSync=createRenderSync({scene,getGame:()=>game,getHero:()=>hero,crowd,weaponVisuals,bossVisuals,enemyVisuals,allyVisuals,shotVisuals,fx,enemies,rescued,bullets,enemyPool,freePool,bulletPool,bulletGeometry,bulletMaterial,bulletGlowMaterial,ordinaryEnemies,camera,cameraTarget,cameraDelta,fill,sun,reduceMotion,getSize:()=>({width:innerWidth,height:innerHeight}),makePlush,positionCameraFill});
setQuality(prefs.quality);reset();resize();renderBestLine();
// since v12.11.0: mobile browser bars and rotation can settle after window resize fires.
globalThis.visualViewport?.addEventListener('resize',()=>{renderDirty=true;resize();});
addEventListener('orientationchange',()=>requestAnimationFrame(resize));
// Visual hero cards drive the original #heroSelect value/change interface.
const heroCards=[$('#heroCardPudding'),$('#heroCardPolar')].filter(Boolean);
function syncHeroCards(){for(const card of heroCards)card.setAttribute('aria-pressed',String(card.dataset.hero===prefs.hero));}
// Restore the remembered hero and diagnostics switch without writing them back.
$('#heroSelect').value=prefs.hero;syncHeroCards();setStatsVisible(prefs.stats,false);
$('#heroSelect').onchange=e=>{prefs.hero=e.target.value==='polar'?'polar':'pudding';$('#heroSelect').value=prefs.hero;syncHeroCards();settings.save();reset();};
for(const card of heroCards)card.onclick=()=>{if(card.dataset.hero===prefs.hero)return;const select=$('#heroSelect');select.value=card.dataset.hero;select.onchange({target:select});};$('#start').onclick=()=>{sfx.unlock();startGame();syncOverlay();};
// since v12.13.0: #start ships disabled as 載入中… until this module has bound it, so a
// tap during a slow first load is not silently lost.
{const start=$('#start');$('#startLabel').textContent=start.dataset.readyText;start.disabled=false;start.setAttribute('aria-busy','false');if(game.status==='ready'&&(document.activeElement===document.body||!document.activeElement))start.focus({preventScroll:true});}
let previous=performance.now();
function loop(now){
 requestAnimationFrame(loop);
 // The first rAF timestamp can precede the load-time performance.now(): never a negative dt.
 const realDt=Math.max(0,(now-previous)/1000),dt=Math.min(.05,realDt);previous=now;
 if(devicePixelRatio!==renderDpr){renderDpr=devicePixelRatio;resize();}
 if(garden||details.length)advanceDetails(now);
 let redrawRequested=renderDirty;
 const active=game.status==='running',movement=input();
 if(active){
  hero.userData.animate?.(Math.min(LIMITS.duration,game.time+dt),Math.hypot(movement.x,movement.z)>.1);
  hero.userData.getMuzzleOffset(game.muzzleOffset);
 }
 game.step(dt,movement);
 if(active){trackRun();hudView.tick(dt);}
 if(active)resolveTaps();
 resolveHover(realDt);
 updateCamera();
 sfx.setActive(game.status==='running'&&!document.hidden);
 sfx.updateMusic(musicSong(game),game.status==='running'?'full':'low',game);
 if(active)effects(dt);else{fx.update(0,camera);weaponVisuals.update(0,[],game,camera,innerHeight);}
 redrawRequested=redrawRequested||renderDirty;
 if(active||renderDirty){syncModels();hudView.sync(game);renderDirty=false;}
 else crowd.sync(null,{dirty:false});
 syncOverlay();choiceTimer.advance(realDt);
 camera.updateMatrixWorld();
 if(active||redrawRequested)hudView.placeMarkers(projectBoss,innerWidth,innerHeight);
 // Running and all other non-paused states always draw. Only a paused frame
 // needs to check for independent camera/viewport changes.
 const renderKey=game.status==='paused'?pausedViewKey(innerWidth,innerHeight,devicePixelRatio,prefs.quality,document.visibilityState,camera.matrixWorld.elements,camera.projectionMatrix.elements):null;
 if(pausedRender.shouldRender({status:game.status,dirty:redrawRequested||renderDirty,key:renderKey}))renderer.render(scene,camera);
 frameTime+=realDt;frames++;
 if(frameTime>.5){fps=Math.round(frames/frameTime);frameTime=0;frames=0;if(prefs.stats)syncStats();}
}
requestAnimationFrame(loop);
requestAnimationFrame(()=>setTimeout(()=>scheduleDetails(installDetail),0));
window.__PLUSH_QA__={get shadowMap(){const map=sun.shadow.map;return {enabled:renderer.shadowMap.enabled,size:sun.shadow.mapSize.x,allocated:map?map.width:0,textures:renderer.info.memory?.textures??null};},revision:'v12.19.0-para-with-boss-r1',get records(){return readRecords(storage());},get settings(){return readSettings(storage());},get autoChoice(){return choiceTimer.state;},get choiceTimer(){return choiceTimer;},get audio(){return sfx;},get hud(){return hudView;},get shaderWarmup(){return {...shaderWarmup,programs:renderer.info.programs?.length??0};},get presentation(){return {notice:hud.notice.textContent,noticeTimer:hudView.noticeTimer,bossesRescued:runTrack.bosses,bossClock:hud.bossClockText.textContent};},get game(){return game;},get renderer(){return renderer;},get scene(){return scene;},get camera(){return camera;},setMap(index){debugMap=String(index);reset();startGame();syncOverlay();},pause,resume,restart,get weaponVisuals(){return weaponVisuals;},get bossVisuals(){return bossVisuals;},get enemyVisuals(){return enemyVisuals.stats;},get shotVisuals(){return shotVisuals;},get allyVisuals(){return allyVisuals.stats;},quality:setQuality,limits:LIMITS,cameraSpec:CAMERA,screenToWorldInput,screenToWorldAt,get effects(){return {halos:fx.haloCount,particles:fx.particleCount};},previewRescue(){pausedRender.invalidate();fx.burst(game.player.x+1.6,game.player.z);},get crowd(){return crowd.stats;},get settingsStore(){return settings;},get input(){return {stick:{id:stick.id,x:stick.x,z:stick.z},hover:{id:hover.id,point:pickupState.hoverPoint,moved:pickupState.hoverMoved,label:pickupState.hoverLabel},taps:taps.size,keys:keys.size};},renderOnce(){pausedRender.invalidate();syncModels();updateCamera();fx.update(0,camera);weaponVisuals.update(0,[],game,camera,innerHeight);hudView.sync(game);camera.updateMatrixWorld();hudView.placeMarkers(projectBoss,innerWidth,innerHeight);syncOverlay();renderDirty=false;renderer.render(scene,camera);}};
