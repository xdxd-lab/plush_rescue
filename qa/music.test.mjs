// Background music (music.js) and its wiring in audio.js, against a fake Web Audio
// context that records every node, start/stop time and gain automation.
// Run: node --test qa/music.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {createMusic,SONGS,MUSIC_TIMING,noteFrequency} from '../music.js';
import {createAudio,MUSIC_MIX,AUDIO_EVENTS} from '../audio.js';
import {defaultSettings} from '../ui.js';

function param(value=0){
 const p={value,events:[],
  setValueAtTime(v,t){this.value=v;this.events.push(['set',v,t]);},
  linearRampToValueAtTime(v,t){this.value=v;this.events.push(['linear',v,t]);},
  exponentialRampToValueAtTime(v,t){this.value=v;this.events.push(['exp',v,t]);},
  cancelScheduledValues(t){this.events.push(['cancel',t]);},cancelAndHoldAtTime(t){this.events.push(['hold',t]);}};
 return p;
}
function fakeContext(){
 const nodes={sources:[],gains:[],buffers:0};
 class Context{
  constructor(){this.state='running';this.now=1;this.sampleRate=8000;this.destination={name:'destination'};this.nodes=nodes;}
  get currentTime(){return this.now;}
  resume(){this.state='running';return Promise.resolve();}
  suspend(){this.state='suspended';return Promise.resolve();}
  node(extra){return {connected:new Set(),connect(t){this.connected.add(t);},disconnect(){this.connected.clear();this.disconnected=true;},...extra};}
  createGain(){const g=this.node({gain:param(1)});nodes.gains.push(g);return g;}
  source(kind){const s=this.node({kind,startAt:null,stopAt:[],onended:null,start(t){this.startAt=t;},stop(t){this.stopAt.push(t);}});nodes.sources.push(s);return s;}
  createOscillator(){const o=this.source('osc');o.type='';o.frequency=param(440);return o;}
  createBufferSource(){const s=this.source('noise');s.buffer=null;return s;}
  createBuffer(channels,length,rate){nodes.buffers++;const data=new Float32Array(length);return {length,sampleRate:rate,getChannelData:()=>data};}
  createDynamicsCompressor(){const p=()=>({value:0});return this.node({threshold:p(),knee:p(),ratio:p(),attack:p(),release:p()});}
 }
 return Context;
}
// End every source whose stop time has passed, as the audio thread would.
function settle(context){for(const s of context.nodes.sources)if(!s.ended&&s.stopAt.length&&Math.min(...s.stopAt)<=context.now){s.ended=true;s.onended?.();}}
function setup(){const Context=fakeContext(),context=new Context(),output=context.createGain(),music=createMusic({context,output});return {context,music,output};}
function run(context,music,song,seconds,mode='full',frame=1/60){for(let t=0;t<seconds;t+=frame){context.now+=frame;music.update(song,mode);settle(context);}}

test('scores: note names, loop lengths and every event inside its loop',()=>{
 assert.equal(noteFrequency('A4'),440);assert.ok(Math.abs(noteFrequency('C4')-261.6256)<1e-3);assert.ok(Math.abs(noteFrequency('Bb3')-noteFrequency('A#3'))<1e-9);
 assert.throws(()=>noteFrequency('H2'));
 for(const song of Object.values(SONGS)){
  assert.equal(song.steps%16,0,song.id+' loops on whole bars');assert.equal(song.events.length,song.steps);
  assert.ok(song.loopSeconds>10&&song.loopSeconds<20,song.id+' loop '+song.loopSeconds);
  for(const list of song.events)for(const e of list){assert.ok(['tone','kick','clap','hat'].includes(e.kind));assert.ok(e.level>0&&e.level<.2);if(e.kind==='tone')assert.ok(e.freq>40&&e.freq<3000&&e.len>0);}
 }
 assert.notEqual(SONGS.main.bpm,SONGS.boss.bpm);
});

test('notes are queued only inside the lookahead, on the step grid, from the context clock',()=>{
 const {context,music}=setup();music.update('main');const t0=context.now+.05,dur=SONGS.main.stepDur;
 run(context,music,'main',3);
 const starts=context.nodes.sources.map(s=>s.startAt);
 assert.ok(starts.every(t=>t<=context.now+MUSIC_TIMING.lookahead+1e-9),'nothing beyond the lookahead');
 for(const t of starts){const k=(t-t0)/dur;assert.ok(Math.abs(k-Math.round(k))<1e-6,'start '+t+' is on the grid');}
 assert.equal(music.state.song,'main');assert.equal(music.state.decks,1);
});

test('a stall skips the missed notes and keeps the beat; nothing is scheduled in the past',()=>{
 const {context,music}=setup();run(context,music,'main',1);const before=context.nodes.sources.length,t0=context.nodes.sources[0].startAt,dur=SONGS.main.stepDur;
 context.now+=2.5;music.update('main');
 const fresh=context.nodes.sources.slice(before);
 assert.ok(fresh.length>0);assert.ok(fresh.every(s=>s.startAt>=context.now-1e-9),'no late notes after the stall');
 assert.ok(fresh.every(s=>s.startAt<=context.now+MUSIC_TIMING.lookahead+1e-9),'no catch-up burst');
 for(const s of fresh){const k=(s.startAt-t0)/dur;assert.ok(Math.abs(k-Math.round(k))<1e-6,'still on the grid');}
 assert.ok(music.state.skipped>0);
});

test('a suspended context queues nothing; on resume the grid continues without a burst',()=>{
 const {context,music}=setup();run(context,music,'main',.5);const before=context.nodes.sources.length;
 context.state='suspended';for(let i=0;i<30;i++)music.update('main');assert.equal(context.nodes.sources.length,before);
 context.state='running';context.now+=.01;music.update('main');
 assert.ok(context.nodes.sources.slice(before).every(s=>s.startAt>=context.now-1e-9));
});

test('boss crossfade: old deck ramps to zero, boss deck ramps up after the cue, then back to main',()=>{
 const {context,music}=setup();run(context,music,'main',2);
 const switchAt=context.now;music.update('boss');
 assert.equal(music.state.song,'boss');assert.equal(music.state.decks,2);
 const scene=context.nodes.gains[1],deckGains=context.nodes.gains.filter(g=>g.connected.has(scene));
 assert.equal(deckGains.length,2);const [oldDeck,bossDeck]=deckGains;
 assert.ok(oldDeck.gain.events.some(e=>e[0]==='linear'&&e[1]===0&&Math.abs(e[2]-(switchAt+MUSIC_TIMING.crossfade))<1e-9),'main fades out over the crossfade');
 assert.deepEqual(bossDeck.gain.events.slice(-2),[['set',0,switchAt+MUSIC_TIMING.bossDelay],['linear',SONGS.boss.gain,switchAt+MUSIC_TIMING.bossDelay+MUSIC_TIMING.crossfade]],'boss deck starts silent after the boss cue, then fades to its track gain');
 assert.equal(SONGS.main.gain,1);assert.ok(Math.abs(20*Math.log10(SONGS.boss.gain)+1.51)<.05,'boss gain -1.51 dB (main - 3 LU, measured in browser-chrome.mjs)');
 run(context,music,'boss',2);assert.equal(music.state.decks,1,'faded deck is removed');
 music.update('main');assert.equal(music.state.song,'main');run(context,music,'main',2);assert.equal(music.state.decks,1);
});

test('rapid switching never stacks more than one fading deck next to the playing one',()=>{
 const {context,music}=setup();
 for(let i=0;i<40;i++){context.now+=.05;music.update(i%2?'boss':'main');settle(context);assert.ok(music.state.decks<=2,'decks '+music.state.decks);}
 run(context,music,null,3);assert.equal(music.state.decks,0);assert.equal(music.state.voices,0,'every voice released');
});

test('halt drops queued notes and frees every node; dispose disconnects the buses',()=>{
 const {context,music,output}=setup();run(context,music,'boss',1.5);
 const now=context.now,queued=context.nodes.sources.filter(s=>s.startAt>now+MUSIC_TIMING.halt);assert.ok(queued.length>0);
 music.halt();
 for(const s of queued)assert.ok(s.stopAt.some(t=>t<=s.startAt),'queued note stops before it starts');
 context.now+=.5;settle(context);music.update(null);
 assert.equal(music.state.voices,0);assert.equal(music.state.decks,0);
 assert.ok(context.nodes.sources.every(s=>s.ended&&s.disconnected));
 music.dispose();assert.ok(context.nodes.gains.filter(g=>g!==output).every(g=>g.connected.size===0));
});

test('low mode and ducking change only the shared gains, never the score',()=>{
 const {context,music}=setup();run(context,music,'main',.5);const n=music.state.notes;
 music.update('main','low');assert.equal(music.state.mode,'low');
 const scene=context.nodes.gains[1],duck=context.nodes.gains[2];
 assert.ok(scene.gain.events.some(e=>e[0]==='linear'&&e[1]===MUSIC_TIMING.low));
 music.duck();assert.ok(duck.gain.events.some(e=>e[0]==='linear'&&e[1]===MUSIC_TIMING.duck&&Math.abs(e[2]-(context.now+MUSIC_TIMING.duckAttack))<1e-9));assert.deepEqual(duck.gain.events.at(-1),['linear',1,context.now+1]);
 run(context,music,'main',.5,'low');assert.ok(music.state.notes>n,'music keeps playing under menus');
});

test('the score uses no Math.random',()=>{
 const original=Math.random;Math.random=()=>{throw new Error('Math.random called');};
 try{const {context,music}=setup();run(context,music,'main',SONGS.main.loopSeconds+1);music.update('boss');run(context,music,'boss',2);}
 finally{Math.random=original;}
});

// audio.js wiring
function audioSetup({volume=.5,music=.5,muted=false}={}){
 const Context=fakeContext();let v=volume,m=music,mu=muted,ctx;
 const audio=createAudio({getContextClass:()=>class extends Context{constructor(){super();ctx=this;}},volume:()=>v,musicVolume:()=>m,muted:()=>mu});
 return {audio,ctx:()=>ctx,set:o=>{if('volume' in o)v=o.volume;if('music' in o)m=o.music;if('muted' in o)mu=o.muted;audio.syncSettings();}};
}
test('music has its own bus and volume; mute all silences both; zero music stops scheduling',async()=>{
 const a=audioSetup({volume:0,music:.5});assert.equal(await a.audio.unlock(),true,'music alone opens the context');
 const run={},ctx=a.ctx(),[sfxBus,musicBus]=ctx.nodes.gains;
 assert.equal(sfxBus.gain.value,0);assert.equal(musicBus.gain.value,.5*MUSIC_MIX);
 a.audio.updateMusic('main','full',run);ctx.now+=.3;a.audio.updateMusic('main','full',run);assert.ok(a.audio.music.notes>0);
 a.set({volume:.8});assert.equal(musicBus.gain.value,.5*MUSIC_MIX,'sound-effect volume leaves music alone');
 a.set({muted:true});assert.equal(musicBus.gain.value,0);assert.equal(sfxBus.gain.value,0);
 const n=a.audio.music.notes;ctx.now+=1;a.audio.updateMusic('main','full',run);assert.equal(a.audio.music.notes,n,'muted music schedules nothing');
 a.set({muted:false});assert.equal(musicBus.gain.value,.5*MUSIC_MIX);settle(ctx);a.audio.updateMusic('main','full',run);assert.ok(a.audio.music.notes>n,'unmute resumes');
 a.set({music:0});const m=a.audio.music.notes;ctx.now+=1;a.audio.updateMusic('main','full',run);assert.equal(a.audio.music.notes,m);
 const none=audioSetup({volume:0,music:0});assert.equal(await none.audio.unlock(),false,'both at zero: no context');
});

test('hurt and boss cues duck the music; a new run restarts the track; sleep drops queued notes',async()=>{
 const a=audioSetup();await a.audio.unlock();const ctx=a.ctx(),run1={},run2={};
 a.audio.updateMusic('main','full',run1);ctx.now+=.5;a.audio.updateMusic('main','full',run1);
 const duck=ctx.nodes.gains[3];const before=duck.gain.events.length;
 a.audio.play('shot');assert.equal(duck.gain.events.length,before,'ordinary sounds do not duck');
 a.audio.play('hurt');assert.ok(duck.gain.events.length>before);
 const decks=()=>a.audio.music.decks;a.audio.updateMusic('main','full',run2);assert.equal(decks(),2,'restart fades the old deck and starts bar one');
 ctx.now+=1;settle(ctx);a.audio.updateMusic('main','full',run2);assert.equal(decks(),1);
 const now=ctx.now,queued=ctx.nodes.sources.filter(s=>s.startAt>now+MUSIC_TIMING.halt);a.audio.sleep();assert.equal(ctx.state,'suspended');
 for(const s of queued)assert.ok(s.stopAt.some(t=>t<=s.startAt));
});

test('title and results are silent; menus keep the run track at the low level',async()=>{
 const a=audioSetup();await a.audio.unlock();const ctx=a.ctx(),game={};
 a.audio.updateMusic(null,'low',game);assert.equal(a.audio.music.decks,0);
 a.audio.updateMusic('main','full',game);ctx.now+=.2;a.audio.updateMusic('main','low',game);assert.equal(a.audio.music.mode,'low');assert.equal(a.audio.music.song,'main');
 a.audio.updateMusic(null,'low',game);ctx.now+=2;settle(ctx);a.audio.updateMusic(null,'low',game);assert.equal(a.audio.music.decks,0);assert.equal(a.audio.music.voices,0);
});

test('mix guard: at default volumes a ducked track stays well under the hurt and boss cues',()=>{
 // Offline renders (PR8 evidence) put the ducked default track >= 6 dB under both cues with
 // these gains; this keeps a later retune from quietly raising the music above them.
 const d=defaultSettings(),ducked=d.musicVolume*MUSIC_MIX*MUSIC_TIMING.duck;
 for(const kind of ['hurt','boss'])assert.ok(ducked<=AUDIO_EVENTS[kind].level*d.volume*1.5,kind+': ducked music bus '+ducked);
 assert.ok(MUSIC_TIMING.duckAttack<=.02,'duck lands within the first 20 ms of the cue');
});
