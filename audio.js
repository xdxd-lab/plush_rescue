// Synthesized audio: event sounds plus, since v12.12.0, background music (music.js).
// No audio files and no game-state writes. Sound effects and music have separate
// volumes on separate buses; "mute all" silences both. Levels are set before the limiter
// from offline BS.1770 renders (qa/browser-chrome.mjs), so they can exceed 1.
import {createMusic} from './music.js';
export const AUDIO_EVENTS=Object.freeze({
 hurt:{priority:0,cooldown:.12,type:'triangle',from:120,to:65,level:1.15},
 boss:{priority:0,cooldown:.8,type:'triangle',from:220,to:330,level:.96},
 dash:{priority:0,cooldown:.3,type:'sine',from:300,to:150,level:.86},
 rescue:{priority:1,cooldown:.25,type:'sine',from:740,to:1100,level:1.15},
 skill:{priority:1,cooldown:.4,type:'sine',from:550,to:880,level:.96},
 shot:{priority:2,cooldown:.08,type:'sine',from:420,to:180,level:.24},
 explosion:{priority:2,cooldown:.25,type:'triangle',from:180,to:75,level:.58}
});
const MAX_VOICES=4,LOWER_VOICES=3;
// Not Object.hasOwn: Safari gained it only in 15.4.
const isCue=kind=>Object.prototype.hasOwnProperty.call(AUDIO_EVENTS,kind);
// Music sits under the cues: at 100 % music volume its bus gain is MUSIC_MIX. Tuned with
// offline renders so a ducked default-level track stays >= 6 dB under the hurt and boss cues.
export const MUSIC_MIX=2.27;
// After the limiter: its automatic make-up gain would otherwise push peaks above -1 dBTP.
// Without a limiter the raw mix is scaled back to roughly its earlier, quiet level.
export const OUTPUT_TRIM=Object.freeze({limited:.8,raw:1/6});
// Cues the music ducks under.
const DUCK_EVENTS=new Set(['hurt','boss']);
// End of a cue's fade, scaled with the cue levels so the tail keeps its length.
const CUE_FLOOR=.001;
export function createAudio({getContextClass,volume,muted=()=>false,musicVolume=()=>0}){
 let context,master,masterLevel=null,musicBus=null,musicLevelNow=null,music=null,musicSong=null,musicMode='full',musicRun,active=true,lastError=null,lastWake=-Infinity;
 const voices=new Set(),lastPlayed=new Map();
 const counts={played:0,dropped:0,errors:0};
 function fail(error){lastError=String(error?.message||error);counts.errors++;}
 function level(){const v=volume();return muted()||!Number.isFinite(v)?0:Math.min(1,Math.max(0,v));}
 function musicLevel(){const v=musicVolume();return muted()||!Number.isFinite(v)?0:Math.min(1,Math.max(0,v))*MUSIC_MIX;}
 function rampTo(param,value,t){
  if(typeof param.cancelAndHoldAtTime==='function')param.cancelAndHoldAtTime(t);
  else{param.cancelScheduledValues(t);param.setValueAtTime(param.value,t);}
  param.linearRampToValueAtTime(value,t+.01);
 }
 function release(voice){voices.delete(voice);try{voice.oscillator.disconnect();}catch{}try{voice.gain.disconnect();}catch{}}
 function stopAll(){
  for(const voice of voices){
   if(voice.stopping)continue;voice.stopping=true;
   try{
    const t=context.currentTime;voice.gain.gain.cancelScheduledValues(t);
    voice.gain.gain.setValueAtTime(Math.max(.0001,voice.gain.gain.value),t);
    voice.gain.gain.linearRampToValueAtTime(.0001,t+.01);
    voice.oscillator.stop(t+.01);
   }catch(error){fail(error);try{voice.oscillator.stop();}catch{}release(voice);}
  }
  // Fading voices still count toward the cap until onended; no delayed event queue.
  lastPlayed.clear();
 }
 function syncSettings(){
  try{
   const value=level();
   if(master&&value!==masterLevel){
    const t=context.currentTime;
    if(masterLevel===null)master.gain.setValueAtTime(value,t);else rampTo(master.gain,value,t);
    masterLevel=value;
   }
   if(value===0)stopAll();
   const musicValue=musicLevel();
   if(musicBus&&musicValue!==musicLevelNow){
    const t=context.currentTime;
    if(musicLevelNow===null)musicBus.gain.setValueAtTime(musicValue,t);else rampTo(musicBus.gain,musicValue,t);
    musicLevelNow=musicValue;
   }
   if(musicValue===0)music?.halt();
  }catch(error){fail(error);stopAll();music?.halt();}
 }
 // A context the browser closed (iOS can reclaim one) never runs again: drop it and
 // build a fresh one at the next unlock instead of staying silent for the session.
 function discardClosed(){
  if(context?.state!=='closed')return;
  for(const voice of voices)release(voice);
  try{music?.dispose();}catch{}
  context=null;master=null;masterLevel=null;musicBus=null;musicLevelNow=null;music=null;lastPlayed.clear();
 }
 // since v12.11.0: recover from a suspended or interrupted state (iOS calls, lock screen,
 // another tab taking audio) without waiting for the next pause/resume. Throttled to
 // one attempt per 500 ms of wall time; a rejected resume only records the error.
 function wake(){
  if(!context||context.state==='running'||context.state==='closed'||!wanted())return;
  const now=Date.now();if(now-lastWake<500)return;lastWake=now;
  try{Promise.resolve(context.resume()).catch(fail);}catch(error){fail(error);}
 }
 // since v12.11.0: a hidden page releases the audio device (battery, iOS audio session).
 function wanted(){return (active&&level()>0)||(musicSong!==null&&musicLevel()>0);}
 function sleep(){
  stopAll();music?.halt();
  try{if(context?.state==='running'&&typeof context.suspend==='function')Promise.resolve(context.suspend()).catch(fail);}catch(error){fail(error);}
 }
 function unlock(){
  try{
   discardClosed();
   if(level()===0&&musicLevel()===0){syncSettings();return Promise.resolve(false);}
   if(!context){const Context=getContextClass();if(typeof Context!=='function')return Promise.resolve(false);context=new Context();}
   if(!master){
    master=context.createGain();musicBus=context.createGain();
    const trim=context.createGain();trim.connect(context.destination);
    // Safety limiter: only engages when several loud voices coincide (since v12.11.0).
    if(typeof context.createDynamicsCompressor==='function'){
     const limiter=context.createDynamicsCompressor();
     for(const [key,value] of [['threshold',-10],['knee',6],['ratio',8],['attack',.002],['release',.12]])if(limiter[key])limiter[key].value=value;
     trim.gain.value=OUTPUT_TRIM.limited;limiter.connect(trim);
     master.connect(limiter);musicBus.connect(limiter);
    }else{trim.gain.value=OUTPUT_TRIM.raw;master.connect(trim);musicBus.connect(trim);}
    music=createMusic({context,output:musicBus});
   }
   syncSettings();
   return Promise.resolve(context.resume()).then(()=>context.state==='running',error=>{fail(error);return false;});
  }catch(error){fail(error);return Promise.resolve(false);}
 }
 function setActive(value){const next=Boolean(value);if(active&&!next)stopAll();active=next;if(next)wake();}
 function play(kind){
  const spec=isCue(kind)?AUDIO_EVENTS[kind]:null;
  try{
   if(!spec||!active||!context||!master||context.state!=='running'||level()===0){if(spec)wake();counts.dropped++;return false;}
   if(DUCK_EVENTS.has(kind))try{music?.duck();}catch(error){fail(error);}
   const now=context.currentTime;
   if(now-(lastPlayed.get(kind)??-Infinity)<spec.cooldown||voices.size>=MAX_VOICES||
      (spec.priority>0&&[...voices].filter(v=>v.priority>0).length>=LOWER_VOICES)){counts.dropped++;return false;}
   syncSettings();
   let oscillator,gain,voice;
   try{
    oscillator=context.createOscillator();gain=context.createGain();
    voice={oscillator,gain,priority:spec.priority,stopping:false};voices.add(voice);
    oscillator.onended=()=>release(voice);
    oscillator.type=spec.type;oscillator.frequency.setValueAtTime(spec.from,now);
    oscillator.frequency.exponentialRampToValueAtTime(spec.to,now+.08);
    gain.gain.setValueAtTime(.0001,now);gain.gain.linearRampToValueAtTime(spec.level,now+.005);
    gain.gain.exponentialRampToValueAtTime(CUE_FLOOR,now+.1);
    oscillator.connect(gain);gain.connect(master);oscillator.start();oscillator.stop(now+.11);
    lastPlayed.set(kind,now);counts.played++;return true;
   }catch(error){
    try{oscillator?.stop();}catch{}
    if(voice)release(voice);else{try{oscillator?.disconnect();}catch{}try{gain?.disconnect();}catch{}}
    throw error;
   }
  }catch(error){fail(error);return false;}
 }
 function playEvents(events){
  // Sort a fresh list: callers retain every original event in its original order.
  const kinds=[...new Set(events.map(e=>e.kind).filter(isCue))];
  kinds.sort((a,b)=>AUDIO_EVENTS[a].priority-AUDIO_EVENTS[b].priority||a.localeCompare(b));
  let started=0;for(const kind of kinds){if(started===MAX_VOICES)break;if(play(kind))started++;}return started;
 }
 // Each frame: which track should sound (null, 'main', 'boss'), at 'full' or 'low' level.
 // A new `run` value (the game object) restarts the track from its first bar.
 function updateMusic(song,mode='full',run){
  const next=song??null,restart=next!==null&&run!==undefined&&musicRun!==undefined&&run!==musicRun;
  musicSong=next;musicMode=mode;if(run!==undefined)musicRun=run;
  if(!music)return;
  try{
   if(musicLevel()===0){music.halt();music.update(null,mode);return;}
   if(restart)music.restart(next);
   music.update(next,mode);
   if(next)wake();
  }catch(error){fail(error);try{music.halt();}catch{}}
 }
 return {play,playEvents,unlock,setActive,syncSettings,stopAll,wake,sleep,updateMusic,
  get unlocked(){return Boolean(context);},
  get state(){return {context:context?.state??'unavailable',active,voices:voices.size,muted:Boolean(muted()),volume:volume(),musicVolume:musicVolume(),...counts,lastError};},
  get music(){return {wanted:musicSong,mode:musicMode,level:musicLevelNow??0,...(music?.state??{song:null,decks:0,voices:0})};}
 };
}
