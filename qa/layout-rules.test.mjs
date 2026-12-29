// V12 layout rules. Evaluates the stylesheet's media-query cascade for real
// viewport sizes and asserts layout *behaviour* (flow stacking, touch targets,
// minimum type size, drag pass-through, contrast), not copied pixel values.
// It is not a browser layout pass; screenshots remain a separate check.
// Run: node --test qa/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const css=fs.readFileSync(new URL('../style.css',import.meta.url),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');

const VIEWPORTS=[
 {name:'small phone portrait',w:360,h:640,touch:true},
 {name:'phone portrait',w:390,h:844,touch:true},
 {name:'narrow phone',w:320,h:568,touch:true},
 {name:'phone landscape',w:844,h:390,touch:true},
 {name:'small phone landscape',w:568,h:320,touch:true},
 {name:'mid phone landscape',w:667,h:375,touch:true},
 {name:'tablet portrait',w:768,h:1024,touch:true},
 {name:'laptop',w:1280,h:720,touch:false},
 {name:'desktop',w:1440,h:900,touch:false},
];
function conditionMatches(condition,vp){
 const [key,raw='']=condition.split(':').map(x=>x.trim()),value=parseFloat(raw);
 switch(key){
  case 'max-width':return vp.w<=value;case 'min-width':return vp.w>=value;
  case 'max-height':return vp.h<=value;case 'min-height':return vp.h>=value;
  case 'orientation':return raw===(vp.w>vp.h?'landscape':'portrait');
  case 'hover':return raw===(vp.touch?'none':'hover');
  case 'pointer':return raw===(vp.touch?'coarse':'fine');
  case 'forced-colors':return Boolean(vp.forced)&&raw==='active';
  case 'prefers-reduced-motion':return Boolean(vp.reduce)&&raw==='reduce';
  default:throw new Error('Unrecognized media condition: '+condition);
 }
}
function mediaMatches(prelude,vp){
 const query=prelude.replace(/^@media/,'');
 return query.split(',').some(part=>[...part.matchAll(/\(([^)]+)\)/g)].every(([,c])=>conditionMatches(c,vp)));
}
// Collect [selector, declarations] for every rule active at this viewport, in order.
function activeRules(vp){
 const rules=[];
 (function walk(source,active){let i=0;while(i<source.length){const start=source.indexOf('{',i);if(start<0)break;let depth=1,end=start+1;while(depth&&end<source.length){if(source[end]==='{')depth++;else if(source[end]==='}')depth--;end++;}
  const prelude=source.slice(i,start).trim(),body=source.slice(start+1,end-1);i=end;
  if(prelude.startsWith('@media'))walk(body,active&&mediaMatches(prelude,vp));
  else if(prelude.startsWith('@keyframes'))continue;
  else if(active){const decl={};for(const pair of body.split(';')){const k=pair.indexOf(':');if(k>0)decl[pair.slice(0,k).trim()]=pair.slice(k+1).trim().replace(/!important$/,'').trim();}rules.push({selectors:prelude.split(',').map(s=>s.trim()),decl});}
 }})(css,true);
 return rules;
}
function declarationsAt(selector,vp){const out={};for(const r of activeRules(vp))if(r.selectors.includes(selector))Object.assign(out,r.decl);return out;}
function rootVars(vp){const vars={};for(const r of activeRules(vp))if(r.selectors.includes(':root'))for(const [k,v] of Object.entries(r.decl))if(k.startsWith('--'))vars[k]=v;return vars;}
const px=(value,vars={})=>{if(value===undefined)return undefined;const v=value.replace(/var\((--[\w-]+)\)/g,(_,n)=>vars[n]??'');const m=/^(-?[\d.]+)px$/.exec(v.trim());return m?Number(m[1]):undefined;};

test('HUD stacks are flow layouts: no element is placed by a hard-coded offset from another row',()=>{
 for(const vp of VIEWPORTS){
  const top=declarationsAt('#topbar',vp),foot=declarationsAt('footer',vp);
  assert.equal(top.display,'flex',vp.name);assert.equal(top['flex-direction'],'column',vp.name);
  assert.equal(foot.display,'grid',vp.name);
  for(const sel of ['#hud','.timer','#bossPanel','#mapBadge','#moveHint','.experience','#twoHandedBar','.equipment','#stats']){
   const d=declarationsAt(sel,vp);
   assert.ok(!('top' in d)&&!('bottom' in d),`${vp.name}: ${sel} must sit in flow, found top/bottom`);
  }
 }
});

test('fullscreen drag (V8): readouts pass pointer input through; only real buttons opt in',()=>{
 for(const vp of VIEWPORTS){
  for(const sel of ['#topbar','footer','#notice','#stick','#vignette','#moveHint'])assert.equal(declarationsAt(sel,vp)['pointer-events'],'none',`${vp.name}: ${sel}`);
  for(const sel of ['#pause','#stowTwoHanded'])assert.equal(declarationsAt(sel,vp)['pointer-events'],'auto',`${vp.name}: ${sel}`);
 }
 // No other HUD selector re-enables pointer input.
 for(const vp of VIEWPORTS)for(const r of activeRules(vp))if(r.decl['pointer-events']==='auto')for(const s of r.selectors)assert.ok(['#pause','#stowTwoHanded'].includes(s),`${vp.name}: unexpected pointer-events:auto on ${s}`);
});

test('touch targets stay at least 44px (36px buttons carry a 4px hit-area extension)',()=>{
 for(const vp of VIEWPORTS){
  const vars=rootVars(vp),pause=declarationsAt('#pause',vp);
  assert.ok(px(pause.width,vars)>=44&&px(pause.height,vars)>=44,`${vp.name}: pause ${pause.width}×${pause.height}`);
  const stow=declarationsAt('#stowTwoHanded',vp),after=declarationsAt('#stowTwoHanded::after',vp);
  const extension=after.inset?-px(after.inset)*2:0;
  assert.ok(px(stow['min-height'])+extension>=44,`${vp.name}: two-handed toggle ${stow['min-height']} + ${extension}`);
  for(const sel of ['.primary','.text-button','.setting','.segment'])assert.ok(px(declarationsAt(sel,vp)['min-height'])>=44,`${vp.name}: ${sel}`);
 }
});

test('no active rule sets text smaller than 11px at any viewport',()=>{
 for(const vp of VIEWPORTS)for(const r of activeRules(vp)){
  const size=px(r.decl['font-size']);if(size!==undefined)assert.ok(size>=11,`${vp.name}: ${r.selectors.join(',')} font-size ${size}px`);
  const font=/(\d+(?:\.\d+)?)px/.exec(r.decl.font||'');if(font)assert.ok(Number(font[1])>=11,`${vp.name}: ${r.selectors.join(',')} font ${font[1]}px`);
 }
});

test('portrait phones give the two-handed bar its own row; landscape keeps it beside the loadout',()=>{
 const rows=vp=>[...(declarationsAt('footer',vp)['grid-template-areas']||'').matchAll(/"([^"]+)"/g)].map(m=>m[1].trim().split(/\s+/));
 for(const vp of VIEWPORTS.filter(v=>v.w<=600&&v.h>v.w)){const r=rows(vp);assert.ok(r.some(row=>row.length===1&&row[0]==='two'),vp.name);assert.ok(r.some(row=>row[0]==='equip'),vp.name);}
 for(const vp of VIEWPORTS.filter(v=>v.h<=500&&v.w>v.h)){const r=rows(vp);assert.ok(r.some(row=>row.includes('equip')&&row.includes('two')),vp.name);}
 for(const vp of VIEWPORTS)assert.deepEqual(rows(vp).at(-1),rows(vp).at(-1).map(()=>'stats'),`${vp.name}: diagnostics stay the final footer row (V10)`);
});

test('narrow portrait HUD moves the timer to its own row instead of squeezing three columns',()=>{
 for(const vp of VIEWPORTS){
  const areas=declarationsAt('#hud',vp)['grid-template-areas'];
  if(vp.w<=600&&vp.h>vp.w)assert.match(areas,/"timer timer"/,vp.name);
  else assert.match(areas,/"hero timer right"/,vp.name);
 }
});

test('two-column start/pause dialogs only apply to wide landscape, never to short portrait windows',()=>{
 for(const vp of [...VIEWPORTS,{name:'short portrait',w:360,h:480,touch:true},{name:'tiny portrait',w:320,h:480,touch:true}]){
  const ready=declarationsAt('.dialog[data-state="ready"]',vp);
  const wideLandscape=vp.h<=500&&vp.w>vp.h&&vp.w>=560;
  assert.equal(ready.display==='grid',wideLandscape,vp.name);
 }
});

test('V10 diagnostics rule is preserved: the footer reserves the stats row only when shown',()=>{
 assert.match(css,/footer:has\(> #stats:not\(\[hidden\]\)\)\{bottom:/);
 for(const vp of VIEWPORTS){const s=declarationsAt('#stats',vp);assert.equal(s.position,'relative');assert.equal(s['grid-area'],'stats');assert.equal(s['white-space'],'normal');}
});

test('reduced motion disables animations and transitions',()=>{
 const vp={w:390,h:844,touch:true,reduce:true},all=declarationsAt('*',vp);
 assert.match(all['animation-iteration-count']||'',/1/);assert.match(all['transition-duration']||'',/\.001ms/);
});

test('core colour pairs meet WCAG AA contrast',()=>{
 const vars=rootVars({w:1440,h:900,touch:false});
 const hex=v=>{v=v.trim();if(v.startsWith('#')){const s=v.length===4?v.slice(1).split('').map(c=>c+c).join(''):v.slice(1,7);return [0,2,4].map(i=>parseInt(s.slice(i,i+2),16));}const m=/rgba?\(([^)]+)\)/.exec(v);return m[1].split(',').slice(0,3).map(Number);};
 const alpha=v=>{const m=/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(v);return m?Number(m[1]):1;};
 const over=(fg,bg)=>{const a=alpha(fg),f=hex(fg),b=hex(bg);return f.map((c,i)=>c*a+b[i]*(1-a));};
 const lum=rgb=>{const [r,g,b]=rgb.map(c=>{c/=255;return c<=.03928?c/12.92:((c+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
 const ratio=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05);};
 const pairs=[['--d-text','--d-bg'],['--d-dim','--d-bg'],['--d-dim','--d-bg2'],['--d-secondary-text','--d-secondary']];
 for(const [f,b] of pairs)assert.ok(ratio(hex(vars[f]),hex(vars[b]))>=4.5,`${f} on ${b}`);
 assert.ok(ratio([255,255,255],hex(vars['--d-primary']))>=4.5,'white on primary button');
 const desktop={w:1280,h:720,touch:false},hint=declarationsAt('#moveHint',desktop);
 assert.ok(ratio(hex(vars['--text-dim']),over(hint.background,'#fff'))>=4.5,'hint on white scene');
 assert.ok(ratio(hex(declarationsAt('#hud.critical #hearts',desktop).color),over(vars['--panel'],'#fff'))>=4.5,'low health on white scene');
 const loading=declarationsAt('.primary:disabled',desktop);
 assert.ok(!loading.opacity&&ratio(hex('#fff'),hex(loading.background))>=4.5,'loading text');
 // HUD panels are translucent: check over the brightest scene background in use.
 for(const scene of ['#e8ead8','#bdc2b1','#17273f']){const panel=over(vars['--panel'],scene);for(const f of ['--text','--text-dim'])assert.ok(ratio(hex(vars[f]),panel)>=4.5,`${f} on panel over ${scene}`);}
});

test('viewport allows user zoom; legacy ids and icon symbols are present',()=>{
 const meta=/<meta name="viewport" content="([^"]+)"/.exec(html)[1];
 assert.doesNotMatch(meta,/user-scalable=no|maximum-scale/);assert.match(meta,/viewport-fit=cover/);
 for(const id of ['world','vignette','hud','heroPortrait','hearts','healthFill','timer','saved','pause','mapBadge','mapName','notice','bossPanel','bossName','bossHp','bossFill','stick','knob','moveHint','level','xpFill','xpLabel','twoHandedBar','twoHandedSlotLabel','twoHandedName','stowTwoHanded','mainWeapon','mainWeaponIcon','mainSlotLabel','mainWeaponName','offhandWeapon','offhandWeaponIcon','offhandSlotLabel','offhandWeaponName','magicMeter','magicLabel','magicFill','stats','overlay','dialog','dialogTitle','heroSelect','start'])assert.match(html,new RegExp(`id="${id}"`),id);
 assert.match(html,/<select id="heroSelect"[^>]*><option value="pudding">[^<]+<\/option><option value="polar">/);
});

test('touch gestures: the game surface takes no browser pan/zoom, dialogs may scroll vertically',()=>{
 for(const vp of VIEWPORTS){
  assert.equal(declarationsAt('#game',vp)['touch-action'],'none',`${vp.name}: #game`);
  assert.equal(declarationsAt('.dialog',vp)['touch-action'],'pan-y',`${vp.name}: .dialog`);
 }
});

// 12.1.1 post-release check. Real Chrome measured the start dialog at 800×600 and the
// pause dialog at 844×390 / 568×320 taller than the window (primary button partly below
// the fold). That is acceptable only while the dialog itself stays a scroll container that
// touch, wheel and keyboard can reach. These rules keep that true at every viewport.
// V12.3.4: start and resume must be visible when a dialog opens, in every window. They stick
// to the scrolling dialog's visible bottom: their wrappers take no box (so the dialog is their
// sticky container), the offset cancels the dialog's bottom padding up to one ring width, and
// a ring in the dialog colour covers the content scrolling under them. Where the start screen
// is two columns the button already sits at the top of its column; where the pause buttons
// sit side by side the row sticks instead. The real-browser check is qa/browser-chrome.mjs.
test('start and resume stick to the visible bottom of a dialog taller than the window',()=>{
 const grid=vp=>vp.h<=500&&vp.w>vp.h&&vp.w>=560;
 for(const vp of [...VIEWPORTS,{name:'short laptop',w:800,h:600,touch:false}]){
  for(const sel of ['#start','#resume']){
   const d=declarationsAt(sel,vp);
   assert.equal(d.position,'sticky',`${vp.name}: ${sel} sticky`);
   assert.equal(d.bottom,'calc(var(--ring) - var(--pad-b))',`${vp.name}: ${sel} offset cancels the dialog padding`);
   assert.ok(px(d['--ring']??declarationsAt('#start',vp)['--ring'])>0,`${vp.name}: ${sel} has a masking ring`);
   assert.match(d['box-shadow'],/0 0 0 var\(--ring\) var\(--d-bg2\)/,`${vp.name}: ${sel} ring in the dialog colour`);
  }
  const dialog=declarationsAt('.dialog',vp);
  assert.ok(px(dialog['--pad-b'])>0,`${vp.name}: dialog bottom padding is a variable the offset can use`);
  assert.match(dialog.padding,/var\(--pad-b\)$/,`${vp.name}: dialog padding uses --pad-b`);
  assert.match(dialog['scroll-padding-bottom'],/^var\(--sticky-clear,\d+px\)$/,`${vp.name}: tabbed-to controls are kept clear of the button`);
  assert.equal(declarationsAt('.pause-actions',vp).display,'contents',`${vp.name}: pause wrapper takes no box by default`);
  assert.equal(declarationsAt('.intro-actions',vp).display,'contents',`${vp.name}: start wrapper takes no box by default`);
  const readyGrid=declarationsAt('.dialog[data-state="ready"] .intro-actions',vp),pauseRow=declarationsAt('.dialog[data-state="paused"] .pause-actions',vp);
  if(grid(vp)){
   assert.equal(readyGrid.display,'block',`${vp.name}: two-column start screen keeps its column`);
   assert.equal(pauseRow.position,'sticky',`${vp.name}: side-by-side pause buttons stick as a row`);
   assert.equal(pauseRow.bottom,'calc(9px - var(--pad-b))',`${vp.name}: pause row offset`);
  }else{assert.equal(readyGrid.display,undefined,vp.name);assert.equal(pauseRow.position,undefined,vp.name);}
 }
 const main=fs.readFileSync(new URL('../main.js',import.meta.url),'utf8')+fs.readFileSync(new URL('../input-controller.js',import.meta.url),'utf8');
 assert.ok(main.includes("dialog.addEventListener('focusin',e=>{"),'focused controls are scrolled clear of the sticky button');
 assert.ok(main.includes(".find(el=>getStyle(el).position==='sticky')"),'the scroll fix follows whichever element is sticky');
});

test('dialogs stay reachable when taller than the window: scroll container, no input capture, focus kept inside',()=>{
 for(const vp of [...VIEWPORTS,{name:'short laptop',w:800,h:600,touch:false}]){
  const d=declarationsAt('.dialog',vp),o=declarationsAt('#overlay',vp);
  assert.equal(d['overflow'],'auto',`${vp.name}: .dialog scrolls`);
  assert.equal(d['max-height'],'100%',`${vp.name}: .dialog is capped to the overlay`);
  assert.equal(d['touch-action'],'pan-y',`${vp.name}: .dialog takes vertical touch scroll`);
  assert.notEqual(o['overflow'],'hidden',`${vp.name}: #overlay does not clip the dialog`);
  for(const sel of ['#start','.primary','.pause-actions'])assert.notEqual(declarationsAt(sel,vp).display,'none',`${vp.name}: ${sel} shown`);
  assert.ok(!['fixed','absolute'].includes(declarationsAt('.primary',vp).position),`${vp.name}: primary stays in the scrolling flow`);
 }
 // V12.3.4: start and resume stick to the dialog's visible bottom (see the sticky test below).
 const main=fs.readFileSync(new URL('../main.js',import.meta.url),'utf8')+fs.readFileSync(new URL('../input-controller.js',import.meta.url),'utf8');
 const dialogs=fs.readFileSync(new URL('../dialogs.js',import.meta.url),'utf8');
 // Touches on a shown dialog are never claimed by the game, so the browser can scroll it.
 assert.ok(main.includes("if(game.status!=='running'||overlay.classList.contains('shown')||e.defaultPrevented"),'pointerdown ignores dialogs');
 assert.ok(main.includes("document.addEventListener('gesturestart',e=>{const game=getGame();if(game.status==='running'&&!overlay.classList.contains('shown')"),'pinch is only blocked during play');
 // Keyboard: the primary action is focused on open and Tab stays inside the dialog
 // (a browser scrolls a tabbed-to control into view).
 assert.ok(dialogs.includes("(prefs.autoChoose&&autoTarget?autoTarget:dialog.querySelector('#keepWeapon,#resume,.choice,#again,#start'))?.focus("),'recommended target focused only when auto-choice is enabled');
 assert.ok(main.includes("if(e.key!=='Tab'||game.status==='running')return;"),'focus trap for Tab');
});

test('field guide is a native keyboard-reachable disclosure; mute and range are full-size touch targets',()=>{
 assert.match(html,/<details class="field-guide"><summary id="fieldGuideToggle" tabindex="0">/);
 for(const vp of VIEWPORTS){
  assert.ok(px(declarationsAt('.field-guide summary',vp)['min-height'])>=44,vp.name);
  assert.ok(px(declarationsAt('#muteAudio',vp)['min-height'])>=44,vp.name);
  assert.ok(px(declarationsAt('.setting input[type=range]',vp).height)>=44,vp.name);
  assert.equal(declarationsAt('.setting input[type=checkbox]',{...vp,forced:true}).appearance,'auto',vp.name);
 }
});
