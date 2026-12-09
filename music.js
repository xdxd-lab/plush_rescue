// Synthesized background music (since v12.12.0). Two looping tracks written for this
// game: "main" (cheerful, F major, 126 BPM) and "boss" (tense but still bouncy,
// D minor, 148 BPM). No audio files, no third-party material, no Math.random and no
// game-state writes: the score is fixed and the only noise source is a local LCG.
//
// Scheduling follows the AudioContext clock, never frame time: each update() queues the
// notes that start within LOOKAHEAD seconds. After a stall (slow frame, hidden tab, an
// interrupted context) the next step is moved to the first grid point after "now": the
// beat stays on its grid and missed notes are dropped, never played late in a burst.
//
// Graph: deck gain (one per playing track, used for fades) -> scene gain (full / low)
// -> duck gain (dips under hurt and boss cues) -> output.
const PITCH={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
export function noteFrequency(name){
 const m=/^([A-G])([#b]?)(\d)$/.exec(name);if(!m)throw new Error('bad note '+name);
 const midi=12*(Number(m[3])+1)+PITCH[m[1]]+(m[2]==='#'?1:m[2]==='b'?-1:0);
 return 440*2**((midi-69)/12);
}
// "A5/2 ./2": note/length in sixteenth steps; "." is a rest.
function parseLine(line){
 const notes=[];let step=0;
 for(const token of line.trim().split(/\s+/)){const [name,len]=token.split('/'),n=Number(len);if(name!=='.')notes.push({step,freq:noteFrequency(name),len:n});step+=n;}
 return {notes,steps:step};
}
const CHORDS={
 F:{root:'F2',stab:['A3','C4','F4']},Dm:{root:'D2',stab:['A3','D4','F4']},Bb:{root:'Bb1',stab:['Bb3','D4','F4']},
 C:{root:'C2',stab:['G3','C4','E4']},Am:{root:'A1',stab:['A3','C4','E4']},Gm:{root:'G1',stab:['G3','Bb3','D4']},A:{root:'A1',stab:['A3','C#4','E4']}
};
const SCORES={
 main:{bpm:126,
  lead:{type:'triangle',level:.085,bell:.022,line:
   'A5/2 C6/2 A5/2 F5/2 G5/4 A5/4 '+'F5/2 D5/2 F5/2 A5/2 G5/6 ./2 '+'D6/2 C6/2 Bb5/2 A5/2 Bb5/4 G5/4 '+'E5/2 G5/2 C6/4 Bb5/2 A5/2 G5/4 '+
   'A5/2 C6/2 F6/4 E6/2 D6/2 C6/4 '+'A5/2 C6/2 E6/2 C6/2 A5/4 E5/4 '+'D5/2 F5/2 Bb5/4 C6/2 Bb5/2 G5/4 '+'A5/4 G5/2 E5/2 F5/6 ./2'},
  // One chord per half bar (8 steps).
  chords:['F','F','Dm','Dm','Bb','Bb','C','C','F','F','Am','Am','Bb','C','F','F'],
  bass:{type:'triangle',level:.11,pattern:[[0,0,3],[4,12,2],[6,7,2]]},
  stab:{level:.022,steps:[2,6],len:1},
  drums:{kick:'x.......x..x....',clap:'....x.......x...',hat:'x.x.x.x.x.x.x.x.',kickLevel:.13,clapLevel:.035,hatLevel:.018}},
 // Boss gain -1.51 dB: measured 1.49 LU under main (BS.1770, qa/loudness.mjs), set to
 // main - 3 LU because listeners heard it as the louder track (brighter, heavier kick).
 boss:{bpm:148,gain:.84,
  lead:{type:'square',level:.032,bell:0,line:
   'D5/2 F5/2 A5/2 F5/2 D6/4 A5/4 '+'C6/2 A5/2 F5/2 A5/2 G5/4 E5/4 '+'F5/2 Bb5/2 D6/2 Bb5/2 C6/4 A5/4 '+'G5/2 C6/2 E6/4 D6/2 C6/2 Bb5/4 '+
   'A5/2 D6/2 F6/2 D6/2 A5/4 F5/4 '+'E5/2 F5/2 G5/2 A5/2 Bb5/4 A5/4 '+'G5/2 Bb5/2 D6/2 Bb5/2 G5/2 A5/2 Bb5/4 '+'A5/4 C#6/4 E6/4 ./4'},
  chords:['Dm','Dm','Dm','Dm','Bb','Bb','C','C','Dm','Dm','Dm','Dm','Gm','Gm','A','A'],
  bass:{type:'triangle',level:.11,pattern:[[0,0,2],[2,0,2],[4,12,2],[6,0,2]]},
  stab:{level:.018,steps:[3,6],len:1},
  drums:{kick:'x...x...x...x...',clap:'....x.......x...',hat:'x.xxx.xxx.xxx.xx',kickLevel:.12,clapLevel:.04,hatLevel:.014}}
};
// Expand a score into one event list per sixteenth step; the loop is exactly `steps` long.
function buildSong(id,score){
 const lead=parseLine(score.lead.line),steps=lead.steps,stepDur=60/score.bpm/4,events=Array.from({length:steps},()=>[]);
 if(steps!==score.chords.length*8||steps%16)throw new Error(id+': lead and chords disagree on loop length');
 for(const n of lead.notes){
  events[n.step].push({kind:'tone',type:score.lead.type,freq:n.freq,len:n.len,level:score.lead.level});
  if(score.lead.bell)events[n.step].push({kind:'tone',type:'sine',freq:n.freq*2,len:Math.min(n.len,2),level:score.lead.bell});
 }
 score.chords.forEach((name,half)=>{
  const chord=CHORDS[name],root=noteFrequency(chord.root),base=half*8;
  for(const [at,semis,len] of score.bass.pattern)events[base+at].push({kind:'tone',type:score.bass.type,freq:root*2**(semis/12),len,level:score.bass.level});
  for(const at of score.stab.steps)for(const note of chord.stab)events[base+at].push({kind:'tone',type:'sine',freq:noteFrequency(note),len:score.stab.len,level:score.stab.level});
 });
 const d=score.drums;
 for(let s=0;s<steps;s++){
  const i=s%16;
  if(d.kick[i]==='x')events[s].push({kind:'kick',level:d.kickLevel});
  if(d.clap[i]==='x')events[s].push({kind:'clap',level:d.clapLevel});
  if(d.hat[i]==='x')events[s].push({kind:'hat',level:d.hatLevel*(i%4===0?1:.7)});
 }
 // gain: whole-track level (deck gain target), set from loudness measurement, not by ear.
 return Object.freeze({id,bpm:score.bpm,gain:score.gain??1,steps,stepDur,loopSeconds:steps*stepDur,events});
}
export const SONGS=Object.freeze({main:buildSong('main',SCORES.main),boss:buildSong('boss',SCORES.boss)});
export const MUSIC_TIMING=Object.freeze({lookahead:.2,fadeIn:.6,crossfade:1.2,bossDelay:.35,fadeOut:1,halt:.06,low:.4,duck:.15,duckAttack:.015,maxVoices:64});

function ramp(param,value,t,dur){
 if(typeof param.cancelAndHoldAtTime==='function')param.cancelAndHoldAtTime(t);
 else{param.cancelScheduledValues(t);param.setValueAtTime(param.value,t);}
 param.linearRampToValueAtTime(value,t+dur);
}
// Deterministic white noise; "bright" is first-differenced (a cheap high-pass) for hats.
function noiseBuffers(context){
 const rate=context.sampleRate||44100,length=Math.round(rate*.25),plain=context.createBuffer(1,length,rate),bright=context.createBuffer(1,length,rate);
 const p=plain.getChannelData(0),b=bright.getChannelData(0);let seed=0x2545f491,prev=0;
 for(let i=0;i<length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const v=seed/2147483648-1;p[i]=v;b[i]=(v-prev)*.5;prev=v;}
 return {plain,bright};
}

export function createMusic({context,output}){
 const scene=context.createGain(),duck=context.createGain();
 scene.gain.setValueAtTime(1,context.currentTime);duck.gain.setValueAtTime(1,context.currentTime);
 scene.connect(duck);duck.connect(output);
 const decks=[],counts={notes:0,skipped:0,started:0};
 let noise=null,mode='full',voices=0;
 function release(deck,voice){if(!deck.voices.delete(voice))return;voices--;try{voice.src.disconnect();}catch{}try{voice.gain.disconnect();}catch{}}
 function cancelVoice(deck,voice,t){
  // Already sounding: the deck fade covers it. Not yet started: stop before its start, so it never plays.
  if(voice.start>t){try{voice.gain.disconnect();}catch{}try{voice.src.stop(t);}catch{}}
 }
 function voice(deck,src,start,stop){
  // A gain node starts at 1: hold it at 0 from now, so nothing leaks before the envelope.
  const gain=context.createGain(),v={src,gain,start};gain.gain.value=0;gain.gain.setValueAtTime(0,context.currentTime);
  src.connect(gain);gain.connect(deck.gain);deck.voices.add(v);voices++;
  src.onended=()=>release(deck,v);src.start(start);src.stop(stop);return gain.gain;
 }
 function playEvent(deck,e,t){
  const stepDur=deck.song.stepDur;
  if(e.kind==='tone'){
   const osc=context.createOscillator(),d=e.len*stepDur;osc.type=e.type;osc.frequency.setValueAtTime(e.freq,t);
   const g=voice(deck,osc,t,t+d+.08);
   g.setValueAtTime(0,t);g.linearRampToValueAtTime(e.level,t+.008);g.exponentialRampToValueAtTime(e.level*.4,t+Math.max(.03,d*.7));g.linearRampToValueAtTime(0,t+d+.06);
  }else if(e.kind==='kick'){
   const osc=context.createOscillator();osc.type='sine';osc.frequency.setValueAtTime(150,t);osc.frequency.exponentialRampToValueAtTime(45,t+.12);
   const g=voice(deck,osc,t,t+.18);g.setValueAtTime(0,t);g.linearRampToValueAtTime(e.level,t+.004);g.exponentialRampToValueAtTime(.0001,t+.16);
  }else{
   noise??=noiseBuffers(context);
   const src=context.createBufferSource(),len=e.kind==='hat'?.035:.09;src.buffer=e.kind==='hat'?noise.bright:noise.plain;
   const g=voice(deck,src,t,t+len+.02);g.setValueAtTime(0,t);g.linearRampToValueAtTime(e.level,t+.002);g.exponentialRampToValueAtTime(.0001,t+len);
  }
 }
 function start(id,at,fade){
  const song=SONGS[id],gain=context.createGain();
  gain.gain.setValueAtTime(0,context.currentTime);gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(song.gain,at+fade);gain.connect(scene);
  const deck={song,gain,step:0,nextTime:at,ending:false,endAt:Infinity,voices:new Set()};decks.push(deck);counts.started++;
  // Never more than one deck fading out next to the playing one: cut the oldest quickly.
  while(decks.filter(d=>d.ending).length>1)stopDeck(decks.find(d=>d.ending),context.currentTime,MUSIC_TIMING.halt,true);
  return deck;
 }
 function stopDeck(deck,t,dur,drop=false){
  if(!deck.ending){deck.ending=true;deck.endAt=t+dur;ramp(deck.gain.gain,0,t,dur);}
  else if(t+dur<deck.endAt){deck.endAt=t+dur;ramp(deck.gain.gain,0,t,dur);}
  for(const v of deck.voices)if(v.start>=deck.endAt)cancelVoice(deck,v,t);
  if(drop)finish(deck,t,true);
 }
 function finish(deck,t,force){
  if(!force&&t<deck.endAt+.05)return;
  for(const v of deck.voices)cancelVoice(deck,v,t);
  try{deck.gain.disconnect();}catch{}
  // Removed from the list; voices still release themselves through onended.
  decks.splice(decks.indexOf(deck),1);
 }
 function pump(deck,t){
  const dur=deck.song.stepDur;
  if(deck.nextTime<t){const skip=Math.ceil((t-deck.nextTime)/dur-1e-9);deck.step=(deck.step+skip)%deck.song.steps;deck.nextTime+=skip*dur;counts.skipped+=skip;}
  while(deck.nextTime<t+MUSIC_TIMING.lookahead&&!(deck.ending&&deck.nextTime>=deck.endAt)){
   if(voices+deck.song.events[deck.step].length<=MUSIC_TIMING.maxVoices)for(const e of deck.song.events[deck.step]){playEvent(deck,e,deck.nextTime);counts.notes++;}
   deck.step=(deck.step+1)%deck.song.steps;deck.nextTime+=dur;
  }
 }
 const current=()=>decks.find(d=>!d.ending)??null;
 // song: null | 'main' | 'boss'. nextMode: 'full' | 'low'. Call every frame.
 function update(song,nextMode='full'){
  const t=context.currentTime;
  if(nextMode!==mode){mode=nextMode;ramp(scene.gain,mode==='low'?MUSIC_TIMING.low:1,t,.35);}
  const playing=current();
  if(!song){if(playing)stopDeck(playing,t,MUSIC_TIMING.fadeOut);}
  else if(!playing)start(song,t+.05,MUSIC_TIMING.fadeIn);
  else if(playing.song.id!==song){
   // Into a boss: wait for the boss cue to sound first. Back to main: plain crossfade.
   stopDeck(playing,t,MUSIC_TIMING.crossfade);start(song,t+(song==='boss'?MUSIC_TIMING.bossDelay:.05),MUSIC_TIMING.crossfade);
  }
  if(context.state==='running')for(const deck of [...decks])pump(deck,t);
  for(const deck of [...decks])if(deck.ending)finish(deck,t,false);
 }
 // A new run starts its track from the first bar.
 function restart(song){const t=context.currentTime,playing=current();if(playing)stopDeck(playing,t,.25);if(song)start(song,t+.3,.3);}
 // Hidden page, zero volume or a closed context: fade quickly and drop queued notes.
 function halt(){const t=context.currentTime;for(const deck of [...decks])stopDeck(deck,t,MUSIC_TIMING.halt);}
 function duckUnder(){
  const t=context.currentTime,g=duck.gain;
  ramp(g,MUSIC_TIMING.duck,t,MUSIC_TIMING.duckAttack);g.setValueAtTime(MUSIC_TIMING.duck,t+.45);g.linearRampToValueAtTime(1,t+1);
 }
 function dispose(){for(const deck of [...decks])finish(deck,context.currentTime,true);for(const node of [scene,duck])try{node.disconnect();}catch{}}
 return {update,restart,halt,duck:duckUnder,dispose,
  get state(){const playing=current();return {song:playing?.song.id??null,mode,decks:decks.length,voices,...counts};}};
}
