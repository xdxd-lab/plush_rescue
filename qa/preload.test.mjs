import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('tiered links cover the runtime exactly and preload only the static closure',async()=>{
  const graph=new Set();
  (function visit(file){
    if(graph.has(file)) return;
    graph.add(file);
    for(const [,to] of read(file).matchAll(/(?:^|[;\n}])\s*(?:import|export)\s*(?:[^'"();]*?from\s*)?['"](\.[^'"]+)['"]/g))
      visit(path.posix.normalize(path.posix.join(path.posix.dirname(file),to)));
  })('main.js');
  assert.ok(graph.size>30&&graph.has('vendor/three.core.js'));
  const links=[...read('index.html').matchAll(/<link\b[^>]*\bhref="([^"]+\.js)"[^>]*>/g)];
  const files=links.map(m=>m[1]);
  const shipped=JSON.parse(read('runtime-manifest.json')).files.map(f=>f.path).filter(f=>f.endsWith('.js'));
  assert.equal(new Set(files).size,files.length,'no duplicates');
  assert.deepEqual(files.sort(),shipped.sort());
  const tiers=new Set();
  for(const [tag,file] of links){
    const tier=tag.match(/data-tier="(critical|early|later)"/)?.[1];
    assert.ok(tier,file);
    tiers.add(tier);
    assert.equal(tier==='critical',graph.has(file),file);
    assert.equal(tag.includes('rel="modulepreload"'),graph.has(file),file);
    if(graph.has(file))assert.match(tag,/fetchpriority="high"/);
    else{
      assert.match(tag,/data-needed-by="[^"]+"/);
      assert.doesNotMatch(tag,/\brel=/);
      assert.match(file,/^[a-z-]+\.js$/);
      const art=await import('../'+file);
      assert.ok(art.gardenPropData||art.groundWeaponParts||art.buildRewardDetail,file);
    }
  }
  assert.deepEqual(tiers,new Set(['critical','early','later']));
  assert.deepEqual([...graph].sort(),files.filter(file=>graph.has(file)));
});

test('only early art starts at once, retries use new URLs, online recovery never reinstalls art',async t=>{
  const {scheduleDetails}=await import('../loading.js');
  const early={dataset:{tier:'early'},getAttribute:()=> 'garden-prop-data.js'};
  let path='missing-art.js';
  const later={dataset:{tier:'later'},getAttribute:()=>path};
  const requests=[],installed=[],removed=[];
  let idle,online,retry,notify;
  const waitForRemoval=()=>new Promise(resolve=>{notify=resolve;});
  globalThis.document={
    querySelectorAll:()=>[early,later],
    createElement:()=>({remove(){removed.push(this.href);notify();}}),
    head:{append(hint){requests.push([hint.href,hint.rel,hint.fetchPriority]);}}
  };
  globalThis.window={
    requestIdleCallback(fn){idle=fn;},
    addEventListener(name,fn){if(name==='online')online=fn;}
  };
  t.after(()=>{delete globalThis.window;delete globalThis.document;});
  t.mock.method(console,'warn',()=>{});
  t.mock.method(globalThis,'setTimeout',fn=>{retry=fn;});
  let done=waitForRemoval();
  scheduleDetails(module=>installed.push(module));
  await done;
  assert.deepEqual(requests,[['./garden-prop-data.js','modulepreload','low']]);
  assert.ok(installed[0].gardenPropData);
  done=waitForRemoval();idle();await done;
  done=waitForRemoval();retry();await done;
  assert.deepEqual(removed.slice(1),['./missing-art.js','./missing-art.js?retry=1']);
  assert.equal(installed.length,1);
  path='loot-reward-detail.js';
  done=waitForRemoval();online();online();await done;
  online();
  assert.ok(installed[1].buildRewardDetail);
  assert.equal(requests.length,4);
  assert.equal(removed.length,4);
});

test('a failing optional file is retried three times with growing waits, each at a new URL, then again once online',async t=>{
  const {scheduleDetails}=await import('../loading.js');
  const link={dataset:{tier:'early'},getAttribute:()=>'never-there.js'};
  const urls=[],timers=[];let online,notify;
  const settled=()=>new Promise(resolve=>{notify=resolve;});
  globalThis.document={querySelectorAll:()=>[link],
    createElement:()=>({remove(){notify();}}),head:{append(hint){urls.push(hint.href);}}};
  globalThis.window={requestIdleCallback(){},addEventListener(name,fn){if(name==='online')online=fn;}};
  t.after(()=>{delete globalThis.window;delete globalThis.document;});
  t.mock.method(console,'warn',()=>{});
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{timers.push([fn,ms]);});
  let done=settled();scheduleDetails(()=>assert.fail('nothing to install'));await done;
  for(let i=0;i<3;i++){done=settled();timers[i][0]();await done;}
  assert.deepEqual(timers.map(([,ms])=>ms),[1000,4000,15000],'bounded');
  done=settled();online();await done;
  assert.equal(timers.length,4,'coming back online starts the series again');
  const stale=timers[3][0];
  done=settled();online();await done;
  stale();assert.equal(urls.length,6,'a timer from before the reconnection does nothing');
  assert.equal(new Set(urls).size,6,'no URL is asked for twice');
});
